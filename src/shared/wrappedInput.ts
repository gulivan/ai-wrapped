// AI Wrapped input format ("aiw": 1): what an assistant writes when it can't
// run the CLI, e.g. ChatGPT summing up the chat history it can see.
//
// Every number is optional. A missing number is unknown, not zero: the
// converter records which numbers are real (`known`) and the stories hide the
// rest. Qualitative parts (topics, achievements, projects, insights, an
// archetype) carry a wrapped on their own. Schema: /schema.json.

import { SESSION_SOURCES, type SessionSource } from "./schema";
import {
  NOTE_STORY_IDS,
  sanitizeSharePayload,
  sourceLabels,
  type CloudUsage,
  type KnownMetric,
  type Recap,
  type SharePayload,
  type StoryNoteSpec,
} from "./shareData";

export const INPUT_VERSION = 1;

export interface WrappedInputRow {
  name: string;
  kind?: "chat" | "api" | "agent";
  provider?: string;
  conversations?: number;
  messages?: number;
  tokens?: number;
  costUsd?: number;
  /** Percent of all use, when only proportions are known. */
  share?: number;
  /** Tokens were estimated (e.g. from text length), not reported. */
  estimated?: boolean;
}

export interface WrappedInput {
  aiw?: 1;
  /** Language for the whole wrapped (BCP 47: "en", "ru", "pt-BR"). */
  lang?: string;
  /** Who made it, e.g. "ChatGPT (GPT-5)". */
  author?: string;
  period?: { from?: string; to?: string; year?: number };
  title?: string;
  subtitle?: string;
  usage?: {
    conversations?: number;
    sessions?: number;
    messages?: number;
    prompts?: number;
    words?: number;
    longestPromptWords?: number;
    tokens?: number;
    costUsd?: number;
    toolCalls?: number;
    hours?: number;
    averageSessionMinutes?: number;
    longestSessionMinutes?: number;
    activeDays?: number;
    streakDays?: number;
  };
  apps?: WrappedInputRow[];
  models?: WrappedInputRow[];
  activity?: {
    daily?: Array<{ date: string; conversations?: number; messages?: number; tokens?: number }>;
    monthly?: Array<{ month: string; conversations?: number; messages?: number; tokens?: number }>;
  };
  topics?: Recap["topics"];
  achievements?: Recap["achievements"];
  projects?: Recap["projects"];
  insights?: string[];
  archetype?: Recap["archetype"];
  /** Prompting style and character portrait (only with the user's consent). */
  portrait?: Recap["portrait"];
  /** Per-story text and looks, keyed by story id (see NOTE_STORY_IDS). */
  slides?: Partial<Record<string, StoryNoteSpec | string>>;
}

export interface ConvertResult {
  payload: SharePayload | null;
  /** Fields that were ignored or adjusted (the wrapped still renders). */
  warnings: string[];
  /** Why nothing could be made. */
  errors: string[];
}

const ONE_DAY = 86_400_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A real, non-negative number, or undefined (never 0 for "missing"). */
const num = (value: unknown, max = 1e13): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(value, max) : undefined;

const str = (value: unknown, max: number): string | undefined => {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : undefined;
};

const validDay = (value: unknown): string | undefined =>
  typeof value === "string" && DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? value : undefined;

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Coding agents we have logos and colours for, matched by name ("Claude Code", "codex"). */
const matchAgent = (name: string): SessionSource | null => {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const labels = sourceLabels();
  for (const source of SESSION_SOURCES) {
    if (key === source || key === labels[source].toLowerCase().replace(/[^a-z0-9]/g, "")) return source;
  }
  return null;
};

/** Measure of use for a row: tokens, else share, messages or conversations. */
const weightOf = (row: { tokens?: number; share?: number; messages?: number; conversations?: number }) =>
  row.tokens ?? row.share ?? row.messages ?? row.conversations;

const rowsOf = (value: unknown, field: string, warnings: string[]): WrappedInputRow[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    warnings.push(`${field}: expected a list`);
    return [];
  }
  return value.flatMap((item, i) => {
    const name = isRecord(item) ? str(item.name, 48) : undefined;
    if (!isRecord(item) || !name) {
      warnings.push(`${field}[${i}]: needs a name`);
      return [];
    }
    const row: WrappedInputRow = { name };
    if (item.kind === "chat" || item.kind === "api" || item.kind === "agent") row.kind = item.kind;
    const provider = str(item.provider, 32);
    if (provider) row.provider = provider;
    for (const key of ["conversations", "messages", "tokens", "costUsd"] as const) {
      const value = num(item[key]);
      if (value !== undefined) row[key] = value;
    }
    const share = num(item.share, 100);
    if (share !== undefined) row.share = share;
    if (item.estimated === true) row.estimated = true;
    if (weightOf(row) === undefined) {
      warnings.push(`${field}[${i}] (${name}): no tokens, share, messages or conversations, left out`);
      return [];
    }
    return [row];
  });
};

/** Turns assistant-written input into a wrapped payload. Never invents numbers. */
export const convertInput = (raw: unknown, now = new Date()): ConvertResult => {
  const warnings: string[] = [];
  if (!isRecord(raw)) return { payload: null, warnings, errors: ["The input must be a JSON object."] };
  if (raw.aiw !== undefined && raw.aiw !== INPUT_VERSION) {
    return { payload: null, warnings, errors: [`Unsupported "aiw" version ${String(raw.aiw)} (expected ${INPUT_VERSION}).`] };
  }
  const input = raw as WrappedInput & Record<string, unknown>;
  const known = new Set<KnownMetric>();
  const usage = isRecord(input.usage) ? input.usage : {};
  if (input.usage !== undefined && !isRecord(input.usage)) warnings.push("usage: expected an object");

  // Activity first: it can tell the period when none is given.
  const activity = isRecord(input.activity) ? input.activity : {};
  const daily = (Array.isArray(activity.daily) ? activity.daily : []).flatMap((item, i) => {
    const date = isRecord(item) ? validDay(item.date) : undefined;
    if (!isRecord(item) || !date) {
      warnings.push(`activity.daily[${i}]: needs a date like 2026-03-14`);
      return [];
    }
    const row = { date, conversations: num(item.conversations), messages: num(item.messages), tokens: num(item.tokens) };
    if (row.tokens === undefined && row.messages === undefined && row.conversations === undefined) {
      warnings.push(`activity.daily[${i}]: no conversations, messages or tokens`);
      return [];
    }
    return [row];
  });
  const monthly = (Array.isArray(activity.monthly) ? activity.monthly : []).flatMap((item, i) => {
    const month = isRecord(item) && typeof item.month === "string" && MONTH.test(item.month) ? item.month : undefined;
    if (!isRecord(item) || !month) {
      warnings.push(`activity.monthly[${i}]: needs a month like 2026-03`);
      return [];
    }
    return [{ month, conversations: num(item.conversations), messages: num(item.messages), tokens: num(item.tokens) }];
  });

  // Period.
  const period = isRecord(input.period) ? input.period : {};
  const year = typeof period.year === "number" && Number.isInteger(period.year) && period.year >= 2000 && period.year <= 2100 ? period.year : undefined;
  const today = isoDay(now.getTime());
  const days = daily.map((row) => row.date).sort();
  const months = monthly.map((row) => row.month).sort();
  let from = validDay(period.from) ?? (year ? `${year}-01-01` : days[0] ?? (months[0] ? `${months[0]}-01` : undefined));
  let to =
    validDay(period.to) ??
    (year ? (String(year) === today.slice(0, 4) ? today : `${year}-12-31`) : days.at(-1) ?? (months.at(-1) ? lastDayOfMonth(months.at(-1) as string) : undefined));
  if (!from || !to) {
    if (!from && !to) warnings.push("period: not given, using this year so far");
    from ??= `${today.slice(0, 4)}-01-01`;
    to ??= today;
  }
  if (dayMs(to) < dayMs(from)) {
    warnings.push("period: 'to' is before 'from', swapped");
    [from, to] = [to, from];
  }
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const range = year ? `year:${year}` : sameYear && from.endsWith("-01-01") ? `year:${from.slice(0, 4)}` : "custom";
  const dateSpanDays = Math.round((dayMs(to) - dayMs(from)) / ONE_DAY) + 1;

  // Totals.
  const sessions = num(usage.sessions) ?? num(usage.conversations);
  if (sessions !== undefined) known.add("sessions");
  const messages = num(usage.messages);
  if (messages !== undefined) known.add("messages");
  const tokens = num(usage.tokens);
  if (tokens !== undefined) known.add("tokens");
  const cost = num(usage.costUsd, 1e8);
  if (cost !== undefined) known.add("cost");
  const toolCalls = num(usage.toolCalls);
  if (toolCalls !== undefined) known.add("toolCalls");
  const hours = num(usage.hours, 1e6);
  if (hours !== undefined && hours > 0) known.add("time");
  const averageMinutes = num(usage.averageSessionMinutes, 1e6);
  const longestMinutes = num(usage.longestSessionMinutes, 1e7);
  if (averageMinutes !== undefined && longestMinutes !== undefined) known.add("sessionLengths");
  const streak = num(usage.streakDays, 100_000);
  if (streak !== undefined) known.add("streak");

  // Daily activity: tokens when every day has them, else messages or conversations.
  const unit: "tokens" | "messages" | "conversations" = daily.length > 0 && daily.every((row) => row.tokens !== undefined)
    ? "tokens"
    : daily.length > 0 && daily.every((row) => row.messages !== undefined)
      ? "messages"
      : "conversations";
  const weight = (row: (typeof daily)[number]) => (unit === "tokens" ? row.tokens : unit === "messages" ? row.messages : row.conversations) ?? 0;
  const timeline = [...new Map(daily.map((row) => [row.date, row])).values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((row) => ({
      date: row.date,
      tokens: weight(row),
      sessions: row.conversations ?? 0,
      costUsd: 0,
      durationMs: 0,
      messages: row.messages ?? 0,
      toolCalls: 0,
    }));
  let activeDays = num(usage.activeDays, 100_000);
  if (timeline.length > 0) {
    known.add("timeline");
    activeDays ??= timeline.filter((row) => row.tokens > 0).length;
  }
  if (activeDays !== undefined) known.add("activeDays");
  const busiest = timeline.reduce<(typeof timeline)[number] | null>((best, row) => (!best || row.tokens > best.tokens ? row : best), null);
  let busiestDayOfWeek = "";
  let weekendSessionPercent = 0;
  if (timeline.length >= 7) {
    const byWeekday = new Array(7).fill(0) as number[];
    for (const row of timeline) byWeekday[new Date(dayMs(row.date)).getUTCDay()] += row.tokens;
    const total = byWeekday.reduce((a, b) => a + b, 0);
    if (total > 0) {
      busiestDayOfWeek = WEEKDAYS[byWeekday.indexOf(Math.max(...byWeekday))] as string;
      weekendSessionPercent = Math.round((((byWeekday[0] ?? 0) + (byWeekday[6] ?? 0)) / total) * 1000) / 10;
      known.add("weekdays");
    }
  }

  // Models, and apps (coding agents with tokens go to agents, the rest to chat apps & APIs).
  const models = rowsOf(input.models, "models", warnings);
  if (models.length > 0 && models.every((row) => row.tokens !== undefined)) known.add("modelTokens");
  const apps = rowsOf(input.apps, "apps", warnings);
  const agentBreakdown: SharePayload["agentBreakdown"] = [];
  const cloud: CloudUsage[] = [];
  for (const row of apps) {
    const source = row.kind !== "chat" && row.kind !== "api" ? matchAgent(row.name) : null;
    if (source && row.tokens !== undefined) {
      agentBreakdown.push({ source, label: sourceLabels()[source], tokens: row.tokens, sessions: row.conversations ?? 0, costUsd: row.costUsd ?? 0 });
    } else {
      cloud.push({
        label: row.name,
        kind: row.kind === "api" ? "api" : "chat",
        tokens: row.tokens ?? 0,
        ...(row.conversations !== undefined ? { conversations: row.conversations } : {}),
        ...(row.messages !== undefined ? { messages: row.messages } : {}),
        ...(row.share !== undefined ? { share: row.share } : {}),
        ...(row.costUsd !== undefined ? { costUsd: row.costUsd } : {}),
        ...(row.estimated ? { estimated: true } : {}),
      });
    }
  }
  if (agentBreakdown.length > 0) known.add("agentTokens");

  // Prompts need a word count to mean anything on their story.
  const prompts = num(usage.prompts);
  const words = num(usage.words);
  const promptStats =
    prompts !== undefined && prompts > 0 && words !== undefined && words > 0
      ? { count: Math.round(prompts), words: Math.round(words), longest: Math.round(num(usage.longestPromptWords) ?? 0) }
      : undefined;
  if (prompts !== undefined && !promptStats) warnings.push("usage.prompts: shown only together with usage.words");

  // Monthly activity goes to the recap.
  const monthsUnit = monthly.every((row) => row.tokens !== undefined) ? "tokens" : monthly.every((row) => row.messages !== undefined) ? "messages" : "conversations";
  const recap = {
    archetype: input.archetype,
    portrait: input.portrait,
    topics: input.topics,
    achievements: input.achievements,
    projects: input.projects,
    insights: input.insights,
    months: monthly
      .map((row) => ({ month: row.month, value: (monthsUnit === "tokens" ? row.tokens : monthsUnit === "messages" ? row.messages : row.conversations) }))
      .filter((row): row is { month: string; value: number } => row.value !== undefined),
    monthsUnit,
  };

  // Notes: author, language, title/subtitle on the first story, per-slide text.
  const stories: Record<string, StoryNoteSpec | string> = {};
  if (isRecord(input.slides)) {
    for (const [id, spec] of Object.entries(input.slides)) {
      if ((NOTE_STORY_IDS as readonly string[]).includes(id) && spec !== undefined) stories[id] = spec as StoryNoteSpec | string;
      else warnings.push(`slides.${id}: unknown story id`);
    }
  }
  const title = str(input.title, 64);
  const subtitle = str(input.subtitle, 180);
  if (title || subtitle) {
    const intro = typeof stories.intro === "string" ? { note: stories.intro } : { ...(stories.intro ?? {}) };
    stories.intro = { ...intro, ...(title ? { title } : {}), ...(subtitle ? { subtitle } : {}) };
  }

  const draft = {
    v: 1,
    known: [...known],
    range,
    dateFrom: from,
    dateTo: to,
    totalSessions: sessions ?? 0,
    ...(messages !== undefined && messages > 0 ? { totalMessages: messages } : {}),
    ...(num(usage.sessions) === undefined && num(usage.conversations) !== undefined ? { sessionUnit: "conversations" } : {}),
    ...(unit !== "tokens" && timeline.length > 0 ? { activityUnit: unit } : {}),
    totalCostUsd: cost ?? 0,
    totalTokens: tokens ?? 0,
    totalToolCalls: toolCalls ?? 0,
    totalDurationMs: (hours ?? 0) * 3_600_000,
    averageSessionDurationMs: (averageMinutes ?? 0) * 60_000,
    longestSessionEstimateMs: (longestMinutes ?? 0) * 60_000,
    currentStreakDays: streak ?? 0,
    currentStreakStartDate: null,
    activeDays: activeDays ?? 0,
    dateSpanDays,
    modelBreakdown: models.map((row) => ({
      model: row.name,
      tokens: weightOf(row) ?? 0,
      sessions: row.conversations ?? 0,
      costUsd: row.costUsd ?? 0,
    })),
    agentBreakdown,
    timeline,
    dailyAgentTokensByDate: {},
    dailyAgentCostsByDate: {},
    dailyModelCostsByDate: {},
    dailyAverageCostUsd: cost !== undefined && activeDays ? cost / activeDays : 0,
    mostExpensiveDay: null,
    topRepos: [],
    hourlyBreakdown: [],
    weekendSessionPercent,
    busiestDayOfWeek,
    busiestSingleDay: busiest && busiest.tokens > 0 ? { date: busiest.date, tokens: busiest.tokens } : null,
    ...(promptStats ? { prompts: promptStats } : {}),
    ...(cloud.length > 0 ? { cloud } : {}),
    recap,
    notes: { author: str(input.author, 40) ?? "AI assistant", ...(typeof input.lang === "string" ? { lang: input.lang } : {}), stories },
  };

  const payload = sanitizeSharePayload(draft);
  if (!payload) return { payload: null, warnings, errors: ["The input couldn't be turned into a wrapped."] };
  if (input.lang !== undefined && !payload.notes?.lang) warnings.push(`lang: "${String(input.lang)}" isn't a language code like "en" or "pt-BR"`);
  const hasContent =
    known.size > 0 || payload.recap !== undefined || payload.cloud !== undefined || payload.modelBreakdown.length > 0 || payload.prompts !== undefined;
  if (!hasContent) return { payload: null, warnings, errors: ["Nothing to show: add usage numbers, apps, models, activity, topics, achievements, projects or insights."] };
  return { payload, warnings, errors: [] };
};

const lastDayOfMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return isoDay(Date.UTC(y, m, 0));
};

/* ---------------- links ---------------- */

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromBase64Url = (text: string): Uint8Array => {
  const clean = text.replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
  const binary = atob(clean + "=".repeat((4 - (clean.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
};

const inflate = async (bytes: Uint8Array): Promise<string> => {
  // zlib (Python's zlib.compress) or raw deflate.
  for (const format of ["deflate", "deflate-raw"] as const) {
    try {
      const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream(format));
      return await new Response(stream).text();
    } catch {
      // Try the next format.
    }
  }
  throw new Error("not compressed data");
};

const deflate = async (text: string): Promise<Uint8Array> => {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

/** Import link with the input in the #fragment (never sent to the server). */
export const importLink = (input: unknown, origin = "https://ai-wrapped.com"): string =>
  `${origin}/import#d=${toBase64Url(new TextEncoder().encode(JSON.stringify(input)))}`;

/** Shorter import link: zlib-compressed. */
export const compressedImportLink = async (input: unknown, origin = "https://ai-wrapped.com"): Promise<string> =>
  `${origin}/import#z=${toBase64Url(await deflate(JSON.stringify(input)))}`;

/**
 * #json= links are often written by hand (assistants without code tools):
 * accept fully encoded, partly encoded (only spaces) or raw JSON. "+" stays a
 * plus ("C++").
 */
const parseLooseJson = (body: string): unknown => {
  const attempts = [body, body.replace(/%(?![0-9a-f]{2})/gi, "%25")];
  for (const attempt of attempts) {
    try {
      return JSON.parse(decodeURIComponent(attempt));
    } catch {
      // Try the next reading.
    }
  }
  return JSON.parse(body);
};

/**
 * Reads input from a URL fragment:
 * #d=<base64url JSON>, #z=<base64url zlib JSON>, #json=<percent-encoded JSON>.
 * Returns null when the fragment holds none of these.
 */
export const readImportFragment = async (hash: string): Promise<{ input: unknown } | { error: string } | null> => {
  const fragment = hash.replace(/^#/, "");
  const match = /^(d|z|json)=([\s\S]*)$/.exec(fragment);
  if (!match) return null;
  const [, kind, body] = match as unknown as [string, "d" | "z" | "json", string];
  try {
    if (kind === "json") return { input: parseLooseJson(body) };
    const text = kind === "d" ? new TextDecoder().decode(fromBase64Url(body)) : await inflate(fromBase64Url(body));
    return { input: JSON.parse(text) as unknown };
  } catch {
    return { error: "The link's data couldn't be read. It may be cut off; try pasting the JSON instead." };
  }
};
