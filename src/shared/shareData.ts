import { SESSION_SOURCES, type SessionSource } from "./schema";
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";

export interface SharePayloadHourlyAgentBreakdown {
  source: SessionSource;
  label: string;
  sessions: number;
  tokens: number;
  costUsd: number;
}

export interface ShareSummaryAgentRow {
  source: SessionSource;
  label: string;
  percentage: number;
  tokens: number;
}

export interface ShareSummaryPayload {
  v: 1;
  range: string;
  dateFrom: string;
  dateTo: string;
  totalSessions: number;
  totalCostUsd: number;
  totalTokens: number;
  totalToolCalls: number;
  activeDays: number;
  dateSpanDays: number;
  longestStreakDays: number;
  topAgents: ShareSummaryAgentRow[];
}

export const NOTE_STORY_IDS = [
  "intro",
  "time",
  "prompts",
  "topics",
  "models",
  "agents",
  "cloud",
  "activity",
  "cost",
  "repos",
  "highlights",
  "hours",
  "archetype",
  "portrait",
  "outro",
] as const;
export type NoteStoryId = (typeof NOTE_STORY_IDS)[number];
export const NOTE_MAX_CHARS = 320;
export const NOTE_AUTHOR_MAX_CHARS = 40;
export const NOTE_TITLE_MAX_CHARS = 64;
export const NOTE_SUBTITLE_MAX_CHARS = 180;

/** Backgrounds a story (or an agent writing notes) can pick. Ids only: the app owns the code. */
export const SCENE_BACKGROUNDS = [
  "strands",
  "heatwave",
  "light-tunnel",
  "side-rays",
  "sliced-waves",
  "line-spiral",
  "halo",
  "lanes",
  "blueprint",
  "letter-glitch",
  "faulty-terminal",
  "threads",
  "iridescence",
  "aurora",
  "plasma",
  "prism",
  "galaxy",
  "dark-veil",
] as const;
export type SceneBackground = (typeof SCENE_BACKGROUNDS)[number];

/** How the big numbers on a story animate in. */
export const NUMBER_STYLES = ["count", "split-flap", "echo"] as const;
export type NumberStyle = (typeof NUMBER_STYLES)[number];

/** What an agent can set on one story. Every field is optional. */
export interface StoryNoteSpec {
  /** Commentary shown in a note card. */
  note?: string;
  /** Replaces the story headline (the story's own numbers still show). */
  title?: string;
  /** Line under the headline. */
  subtitle?: string;
  background?: SceneBackground;
  numbers?: NumberStyle;
}

/** Commentary an agent adds to a wrapped, shown inside each story. */
export interface ShareNotes {
  /** Who wrote it, e.g. "Claude Code" or "Codex (gpt-5)". */
  author: string;
  /** Language the notes are written in (BCP 47, e.g. "ru", "pt-BR"); the wrapped shows in it. */
  lang?: string;
  stories: Partial<Record<NoteStoryId, StoryNoteSpec>>;
}

const cleanText = (value: unknown, max: number): string | null => {
  if (typeof value !== "string") return null;
  // Drop control characters, collapse whitespace.
  const text = value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (text.length === 0) return null;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

export const sanitizeNotes = (value: unknown): ShareNotes | undefined => {
  if (typeof value !== "object" || value === null) return undefined;
  const raw = value as { author?: unknown; stories?: unknown; lang?: unknown };
  const author = cleanText(raw.author, NOTE_AUTHOR_MAX_CHARS);
  if (!author || typeof raw.stories !== "object" || raw.stories === null) return undefined;
  const stories: ShareNotes["stories"] = {};
  for (const id of NOTE_STORY_IDS) {
    const spec = sanitizeStorySpec((raw.stories as Record<string, unknown>)[id]);
    if (spec) stories[id] = spec;
  }
  const lang = typeof raw.lang === "string" && /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i.test(raw.lang.trim()) ? raw.lang.trim() : undefined;
  // Notes without any story text still carry the language.
  if (Object.keys(stories).length === 0 && !lang) return undefined;
  return lang ? { author, lang, stories } : { author, stories };
};

const pick = <T extends string>(allowed: readonly T[], value: unknown): T | undefined =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;

/** A plain string is a note (the original format); objects may also set title, subtitle and looks. */
const sanitizeStorySpec = (value: unknown): StoryNoteSpec | null => {
  if (typeof value === "string") {
    const note = cleanText(value, NOTE_MAX_CHARS);
    return note ? { note } : null;
  }
  if (!isObjectRecord(value)) return null;
  const spec: StoryNoteSpec = {};
  const note = cleanText(value.note, NOTE_MAX_CHARS);
  const title = cleanText(value.title, NOTE_TITLE_MAX_CHARS);
  const subtitle = cleanText(value.subtitle, NOTE_SUBTITLE_MAX_CHARS);
  const background = pick(SCENE_BACKGROUNDS, value.background);
  const numbers = pick(NUMBER_STYLES, value.numbers);
  if (note) spec.note = note;
  if (title) spec.title = title;
  if (subtitle) spec.subtitle = subtitle;
  if (background) spec.background = background;
  if (numbers) spec.numbers = numbers;
  return Object.keys(spec).length > 0 ? spec : null;
};

/* ---------------- usage outside the terminal ---------------- */

/**
 * Totals from chat apps and API dashboards (claude.ai, ChatGPT, provider usage
 * APIs) that an agent computed on the user's machine. Totals only: no text.
 */
export interface CloudUsage {
  /** e.g. "claude.ai", "ChatGPT", "Anthropic API". */
  label: string;
  kind: "chat" | "api";
  /** 0 when unknown (then conversations, messages or share say how much). */
  tokens: number;
  conversations?: number;
  messages?: number;
  /** Share of all use in percent, when only proportions are known. */
  share?: number;
  costUsd?: number;
  /** Tokens were estimated (e.g. from characters in an export), not reported. */
  estimated?: boolean;
}

export const CLOUD_MAX_ROWS = 6;

/**
 * How to compare chat-app rows: the first measure every row has (tokens, share,
 * messages, conversations), or null when they share none; then there are no
 * percentages and rows keep the order they came in.
 */
export const cloudUnit = (rows: CloudUsage[]): "tokens" | "share" | "messages" | "conversations" | null => {
  if (rows.length === 0) return null;
  if (rows.every((row) => row.tokens > 0)) return "tokens";
  for (const key of ["share", "messages", "conversations"] as const) {
    if (rows.every((row) => row[key] !== undefined && (row[key] ?? 0) > 0)) return key;
  }
  return null;
};

/** Rows sorted by their common measure, with each row's part of the whole (null without one). */
export const rankCloud = (rows: CloudUsage[]): Array<{ row: CloudUsage; part: number | null }> => {
  const unit = cloudUnit(rows);
  if (!unit) return rows.map((row) => ({ row, part: null }));
  const value = (row: CloudUsage) => (unit === "tokens" ? row.tokens : row[unit] ?? 0);
  const total = rows.reduce((sum, row) => sum + value(row), 0);
  return [...rows].sort((a, b) => value(b) - value(a)).map((row) => ({ row, part: total > 0 ? value(row) / total : null }));
};

const finiteAtLeastZero = (value: unknown, max: number): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(value, max) : undefined;

export const sanitizeCloud = (value: unknown): CloudUsage[] | undefined => {
  const list = Array.isArray(value) ? value : isObjectRecord(value) && Array.isArray(value.sources) ? value.sources : null;
  if (!list) return undefined;
  const rows: CloudUsage[] = [];
  for (const item of list) {
    if (!isObjectRecord(item)) continue;
    const label = cleanText(item.label, 32);
    const tokens = finiteAtLeastZero(item.tokens, 1e13) ?? 0;
    const conversations = finiteAtLeastZero(item.conversations, 1e8);
    const messages = finiteAtLeastZero(item.messages, 1e9);
    const share = finiteAtLeastZero(item.share, 100);
    // A row needs some measure of use; unknown numbers stay absent, never 0.
    if (!label || (tokens === 0 && !conversations && !messages && !share)) continue;
    const row: CloudUsage = { label, kind: item.kind === "api" ? "api" : "chat", tokens: Math.round(tokens) };
    const costUsd = finiteAtLeastZero(item.costUsd, 1e8);
    if (conversations !== undefined) row.conversations = Math.round(conversations);
    if (messages !== undefined) row.messages = Math.round(messages);
    if (share !== undefined) row.share = Math.round(share * 10) / 10;
    if (costUsd !== undefined) row.costUsd = Math.round(costUsd * 100) / 100;
    if (item.estimated === true) row.estimated = true;
    rows.push(row);
    if (rows.length >= CLOUD_MAX_ROWS) break;
  }
  return rows.length > 0 ? rows : undefined;
};

/* ---------------- trimmed logs ---------------- */

/** An agent whose logs only reach back to `since` (it deletes older sessions). */
export interface LogGap {
  source: SessionSource;
  retentionDays: number;
  /** YYYY-MM-DD: first day still on disk. */
  since: string;
}

export const sanitizeGaps = (value: unknown): LogGap[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const gaps = value.flatMap((item): LogGap[] => {
    if (!isObjectRecord(item) || !isSessionSource(item.source)) return [];
    const days = typeof item.retentionDays === "number" && Number.isFinite(item.retentionDays) ? Math.max(1, Math.round(item.retentionDays)) : null;
    const since = typeof item.since === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.since) ? item.since : null;
    return days && since ? [{ source: item.source, retentionDays: Math.min(days, 100_000), since }] : [];
  });
  return gaps.length > 0 ? gaps.slice(0, SESSION_SOURCES.length) : undefined;
};

/* ---------------- repository names ---------------- */

/** Stable, opaque stand-in for a repository name ("7f3a-c21e"). */
export const maskRepoName = (name: string): string => {
  let h1 = 2166136261;
  let h2 = 5381;
  for (let i = 0; i < name.length; i += 1) {
    const c = name.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2, 33) ^ c;
  }
  const hex = ((h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0")).slice(0, 8);
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
};

/**
 * Repository names are hidden unless the user asks to show them: names become
 * opaque codes, the numbers stay. Safe to call twice.
 */
export const hideRepoNames = <T extends SharePayload>(payload: T): T =>
  payload.reposMasked || payload.topRepos.length === 0
    ? payload
    : { ...payload, reposMasked: true, topRepos: payload.topRepos.map((row) => ({ ...row, repo: maskRepoName(row.repo) })) };

/* ---------------- partial data and recaps ---------------- */

/**
 * Numbers a wrapped can carry. Payloads built from logs know all of them;
 * ones an assistant put together (e.g. from chat history) list what's real, and
 * the stories hide the rest instead of showing zeros.
 */
export const KNOWN_METRICS = [
  "sessions",
  "messages",
  "tokens",
  "cost",
  "toolCalls",
  "time",
  "sessionLengths",
  "activeDays",
  "streak",
  "timeline",
  "weekdays",
  "hours",
  "modelTokens",
  "agentTokens",
] as const;
export type KnownMetric = (typeof KNOWN_METRICS)[number];

/** Whether a number on this wrapped is real (always, for payloads from logs). */
export const knows = (data: Pick<SharePayload, "known">, metric: KnownMetric): boolean =>
  !data.known || data.known.includes(metric);

export const RECAP_LIMITS = { topics: 8, achievements: 6, projects: 5, milestones: 4, insights: 6, months: 24, traits: 5 } as const;

/** Overall feel of a prompting portrait; picks the slide's and the card's look. */
export const PORTRAIT_MOODS = ["calm", "focused", "curious", "playful", "intense", "chaotic", "warm", "bold"] as const;
export type PortraitMood = (typeof PORTRAIT_MOODS)[number];

/**
 * How someone prompts, written by their agent from their prompts (or chats),
 * only with their consent. A summary and scores, never quotes.
 */
export interface Portrait {
  name: string;
  /** Prompting style in a sentence. */
  style?: string;
  /** Character portrait, a few sentences. */
  summary?: string;
  traits?: Array<{ name: string; score: number }>;
  mood?: PortraitMood;
  /** What it was written from. */
  basis?: "prompts" | "conversations";
}

/** Qualitative parts of a wrapped, written by the user's assistant. */
export interface Recap {
  archetype?: { name: string; description?: string };
  topics?: Array<{ name: string; share?: number; description?: string }>;
  achievements?: Array<{ title: string; description?: string }>;
  projects?: Array<{ name: string; description?: string; milestones?: string[] }>;
  insights?: string[];
  portrait?: Portrait;
  /** Activity by month ("2026-03"), in `monthsUnit`. */
  months?: Array<{ month: string; value: number }>;
  monthsUnit?: "conversations" | "messages" | "tokens";
}

const sanitizeKnown = (value: unknown): KnownMetric[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  return KNOWN_METRICS.filter((metric) => value.includes(metric));
};

const textList = (value: unknown, max: number, chars: number): string[] =>
  Array.isArray(value) ? value.map((item) => cleanText(item, chars)).filter((item): item is string => Boolean(item)).slice(0, max) : [];

export const sanitizeRecap = (value: unknown): Recap | undefined => {
  if (!isObjectRecord(value)) return undefined;
  const recap: Recap = {};
  if (isObjectRecord(value.archetype)) {
    const name = cleanText(value.archetype.name, 48);
    const description = cleanText(value.archetype.description, 220);
    if (name) recap.archetype = description ? { name, description } : { name };
  }
  const topics = (Array.isArray(value.topics) ? value.topics : []).flatMap((item) => {
    if (!isObjectRecord(item)) return [];
    const name = cleanText(item.name, 48);
    if (!name) return [];
    const share = finiteAtLeastZero(item.share, 100);
    const description = cleanText(item.description, 140);
    return [{ name, ...(share !== undefined ? { share: Math.round(share * 10) / 10 } : {}), ...(description ? { description } : {}) }];
  });
  if (topics.length > 0) recap.topics = topics.slice(0, RECAP_LIMITS.topics);
  const achievements = (Array.isArray(value.achievements) ? value.achievements : []).flatMap((item) => {
    if (!isObjectRecord(item)) return [];
    const title = cleanText(item.title, 72);
    const description = cleanText(item.description, 160);
    return title ? [description ? { title, description } : { title }] : [];
  });
  if (achievements.length > 0) recap.achievements = achievements.slice(0, RECAP_LIMITS.achievements);
  const projects = (Array.isArray(value.projects) ? value.projects : []).flatMap((item) => {
    if (!isObjectRecord(item)) return [];
    const name = cleanText(item.name, 56);
    if (!name) return [];
    const description = cleanText(item.description, 160);
    const milestones = textList(item.milestones, RECAP_LIMITS.milestones, 90);
    return [{ name, ...(description ? { description } : {}), ...(milestones.length > 0 ? { milestones } : {}) }];
  });
  if (projects.length > 0) recap.projects = projects.slice(0, RECAP_LIMITS.projects);
  if (isObjectRecord(value.portrait)) {
    const raw = value.portrait;
    const name = cleanText(raw.name, 48);
    if (name) {
      const portrait: Portrait = { name };
      const style = cleanText(raw.style, 200);
      const summary = cleanText(raw.summary, 360);
      if (style) portrait.style = style;
      if (summary) portrait.summary = summary;
      const traits = (Array.isArray(raw.traits) ? raw.traits : []).flatMap((item) => {
        if (!isObjectRecord(item)) return [];
        const traitName = cleanText(item.name, 28);
        const score = finiteAtLeastZero(item.score, 100);
        return traitName && score !== undefined ? [{ name: traitName, score: Math.round(score) }] : [];
      });
      if (traits.length > 0) portrait.traits = traits.slice(0, RECAP_LIMITS.traits);
      const mood = pick(PORTRAIT_MOODS, raw.mood);
      if (mood) portrait.mood = mood;
      if (raw.basis === "prompts" || raw.basis === "conversations") portrait.basis = raw.basis;
      recap.portrait = portrait;
    }
  }
  const insights = textList(value.insights, RECAP_LIMITS.insights, 200);
  if (insights.length > 0) recap.insights = insights;
  const months = (Array.isArray(value.months) ? value.months : []).flatMap((item) => {
    if (!isObjectRecord(item) || typeof item.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(item.month)) return [];
    const amount = finiteAtLeastZero(item.value, 1e13);
    return amount !== undefined ? [{ month: item.month, value: amount }] : [];
  });
  if (months.length > 0) {
    recap.months = months.sort((a, b) => a.month.localeCompare(b.month)).slice(-RECAP_LIMITS.months);
    recap.monthsUnit = value.monthsUnit === "messages" || value.monthsUnit === "tokens" ? value.monthsUnit : "conversations";
  }
  return Object.keys(recap).length > 0 ? recap : undefined;
};

export interface SharePayload {
  v: 1;
  notes?: ShareNotes;
  /** Which numbers are real; absent means all (see KNOWN_METRICS). */
  known?: KnownMetric[];
  /** Messages exchanged, when known (chat histories). */
  totalMessages?: number;
  /** The session count means conversations (chat apps), not agent sessions. */
  sessionUnit?: "conversations";
  /** What the daily timeline's `tokens` hold when tokens aren't known. */
  activityUnit?: "conversations" | "messages";
  /** Topics, achievements, projects and insights from the user's assistant. */
  recap?: Recap;
  /** Usage outside the coding agents (chat apps, APIs), as totals. */
  cloud?: CloudUsage[];
  /** Agents whose older logs were deleted, so their numbers start later. */
  gaps?: LogGap[];
  /** Repository names were replaced with opaque codes. */
  reposMasked?: boolean;
  range: string;
  dateFrom: string;
  dateTo: string;
  totalSessions: number;
  totalCostUsd: number;
  totalTokens: number;
  totalToolCalls: number;
  totalDurationMs: number;
  /** Wall-clock time with any session running; sessions in parallel count once. */
  activeTimeMs?: number;
  /** Prompts the user typed: count, words, longest single prompt in words. Numbers only. */
  prompts?: { count: number; words: number; longest: number };
  averageSessionDurationMs: number;
  longestSessionEstimateMs: number;
  currentStreakDays: number;
  currentStreakStartDate: string | null;
  activeDays: number;
  dateSpanDays: number;
  modelBreakdown: Array<{ model: string; tokens: number; sessions: number; costUsd: number }>;
  agentBreakdown: Array<{ source: SessionSource; label: string; tokens: number; sessions: number; costUsd: number }>;
  timeline: Array<{
    date: string;
    tokens: number;
    sessions: number;
    costUsd: number;
    durationMs: number;
    messages: number;
    toolCalls: number;
  }>;
  dailyAgentTokensByDate: Record<string, Record<SessionSource, number>>;
  dailyAgentCostsByDate: Record<string, Record<SessionSource, number>>;
  dailyModelCostsByDate: Record<string, Record<string, number>>;
  dailyAverageCostUsd: number;
  mostExpensiveDay: {
    date: string;
    tokens: number;
    sessions: number;
    costUsd: number;
    durationMs: number;
    messages: number;
    toolCalls: number;
  } | null;
  topRepos: Array<{ repo: string; sessions: number; tokens: number; costUsd: number; durationMs: number }>;
  hourlyBreakdown: Array<{
    hour: number;
    label: string;
    sessions: number;
    tokens: number;
    costUsd: number;
    durationMs: number;
    byAgent: SharePayloadHourlyAgentBreakdown[];
  }>;
  weekendSessionPercent: number;
  busiestDayOfWeek: string;
  busiestSingleDay: { date: string; tokens: number } | null;
}

const isObjectRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isSessionSource = (value: unknown): value is SessionSource =>
  typeof value === "string" && SESSION_SOURCES.includes(value as SessionSource);

const isTimelineRow = (value: unknown): value is SharePayload["timeline"][number] => {
  if (!isObjectRecord(value)) return false;

  return (
    typeof value.date === "string" &&
    isFiniteNumber(value.tokens) &&
    isFiniteNumber(value.sessions) &&
    isFiniteNumber(value.costUsd) &&
    (!("durationMs" in value) || isFiniteNumber(value.durationMs)) &&
    (!("messages" in value) || isFiniteNumber(value.messages)) &&
    (!("toolCalls" in value) || isFiniteNumber(value.toolCalls))
  );
};

const isModelBreakdownRow = (value: unknown): value is SharePayload["modelBreakdown"][number] => {
  if (!isObjectRecord(value)) return false;

  return (
    typeof value.model === "string" &&
    isFiniteNumber(value.tokens) &&
    isFiniteNumber(value.sessions) &&
    isFiniteNumber(value.costUsd)
  );
};

const isAgentBreakdownRow = (value: unknown): value is SharePayload["agentBreakdown"][number] => {
  if (!isObjectRecord(value)) return false;

  return (
    isSessionSource(value.source) &&
    (!("label" in value) || typeof value.label === "string") &&
    isFiniteNumber(value.tokens) &&
    isFiniteNumber(value.sessions) &&
    isFiniteNumber(value.costUsd)
  );
};

const isHourlyAgentBreakdownRow = (
  value: unknown,
): value is SharePayloadHourlyAgentBreakdown => {
  if (!isObjectRecord(value)) return false;

  return (
    isSessionSource(value.source) &&
    (!("label" in value) || typeof value.label === "string") &&
    isFiniteNumber(value.sessions) &&
    isFiniteNumber(value.tokens) &&
    isFiniteNumber(value.costUsd)
  );
};

const isHourlyBreakdownRow = (value: unknown): value is SharePayload["hourlyBreakdown"][number] => {
  if (!isObjectRecord(value)) return false;

  return (
    isFiniteNumber(value.hour) &&
    (!("label" in value) || typeof value.label === "string") &&
    isFiniteNumber(value.sessions) &&
    isFiniteNumber(value.tokens) &&
    isFiniteNumber(value.costUsd) &&
    (!("durationMs" in value) || isFiniteNumber(value.durationMs)) &&
    Array.isArray(value.byAgent) &&
    value.byAgent.every((row) => isHourlyAgentBreakdownRow(row))
  );
};

const isTopRepoRow = (value: unknown): value is SharePayload["topRepos"][number] => {
  if (!isObjectRecord(value)) return false;

  return (
    typeof value.repo === "string" &&
    isFiniteNumber(value.sessions) &&
    isFiniteNumber(value.tokens) &&
    isFiniteNumber(value.costUsd) &&
    isFiniteNumber(value.durationMs)
  );
};

const isDailyAgentMap = (value: unknown): value is SharePayload["dailyAgentTokensByDate"] => {
  if (!isObjectRecord(value)) return false;

  return Object.values(value).every((entry) => {
    if (!isObjectRecord(entry)) return false;
    return Object.entries(entry).every(
      ([source, numericValue]) => isSessionSource(source) && isFiniteNumber(numericValue),
    );
  });
};

const isDailyModelMap = (value: unknown): value is SharePayload["dailyModelCostsByDate"] => {
  if (!isObjectRecord(value)) return false;

  return Object.values(value).every((entry) => {
    if (!isObjectRecord(entry)) return false;
    return Object.values(entry).every((numericValue) => isFiniteNumber(numericValue));
  });
};

const isBusiestSingleDay = (value: unknown): value is NonNullable<SharePayload["busiestSingleDay"]> => {
  if (!isObjectRecord(value)) return false;
  return typeof value.date === "string" && isFiniteNumber(value.tokens);
};

const isShareSummaryAgentRow = (value: unknown): value is ShareSummaryPayload["topAgents"][number] => {
  if (!isObjectRecord(value)) return false;

  return (
    isSessionSource(value.source) &&
    (!("label" in value) || typeof value.label === "string") &&
    isFiniteNumber(value.percentage) &&
    isFiniteNumber(value.tokens)
  );
};

const isSharePayload = (value: unknown): value is SharePayload => {
  if (!isObjectRecord(value) || value.v !== 1) return false;

  return (
    typeof value.range === "string" &&
    typeof value.dateFrom === "string" &&
    typeof value.dateTo === "string" &&
    isFiniteNumber(value.totalSessions) &&
    isFiniteNumber(value.totalCostUsd) &&
    isFiniteNumber(value.totalTokens) &&
    isFiniteNumber(value.totalToolCalls) &&
    isFiniteNumber(value.totalDurationMs) &&
    isFiniteNumber(value.averageSessionDurationMs) &&
    isFiniteNumber(value.longestSessionEstimateMs) &&
    isFiniteNumber(value.currentStreakDays) &&
    (value.currentStreakStartDate === null || typeof value.currentStreakStartDate === "string") &&
    isFiniteNumber(value.activeDays) &&
    isFiniteNumber(value.dateSpanDays) &&
    Array.isArray(value.modelBreakdown) &&
    value.modelBreakdown.every((row) => isModelBreakdownRow(row)) &&
    Array.isArray(value.agentBreakdown) &&
    value.agentBreakdown.every((row) => isAgentBreakdownRow(row)) &&
    Array.isArray(value.timeline) &&
    value.timeline.every((row) => isTimelineRow(row)) &&
    isDailyAgentMap(value.dailyAgentTokensByDate) &&
    isDailyAgentMap(value.dailyAgentCostsByDate) &&
    isDailyModelMap(value.dailyModelCostsByDate) &&
    isFiniteNumber(value.dailyAverageCostUsd) &&
    (value.mostExpensiveDay === null || isTimelineRow(value.mostExpensiveDay)) &&
    Array.isArray(value.topRepos) &&
    value.topRepos.every((row) => isTopRepoRow(row)) &&
    Array.isArray(value.hourlyBreakdown) &&
    value.hourlyBreakdown.every((row) => isHourlyBreakdownRow(row)) &&
    isFiniteNumber(value.weekendSessionPercent) &&
    typeof value.busiestDayOfWeek === "string" &&
    (value.busiestSingleDay === null || isBusiestSingleDay(value.busiestSingleDay))
  );
};

const isShareSummaryPayload = (value: unknown): value is ShareSummaryPayload => {
  if (!isObjectRecord(value) || value.v !== 1) return false;

  return (
    typeof value.range === "string" &&
    typeof value.dateFrom === "string" &&
    typeof value.dateTo === "string" &&
    isFiniteNumber(value.totalSessions) &&
    isFiniteNumber(value.totalCostUsd) &&
    isFiniteNumber(value.totalTokens) &&
    isFiniteNumber(value.totalToolCalls) &&
    isFiniteNumber(value.activeDays) &&
    isFiniteNumber(value.dateSpanDays) &&
    (!("longestStreakDays" in value) || isFiniteNumber(value.longestStreakDays)) &&
    Array.isArray(value.topAgents) &&
    value.topAgents.every((row) => isShareSummaryAgentRow(row))
  );
};

const clampPercentage = (value: number): number => Math.max(0, Math.min(100, value));
const roundToOneDecimal = (value: number): number => Math.round(value * 10) / 10;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_SOURCE_LABELS: Record<SessionSource, string> = {
  claude: "Claude Code",
  codex: "Codex",
  gemini: "Gemini",
  opencode: "OpenCode",
  droid: "Droid",
  copilot: "Copilot",
  amp: "Amp",
  codebuff: "Codebuff",
  goose: "Goose",
  hermes: "Hermes",
  kilo: "Kilo",
  kimi: "Kimi",
  openclaw: "OpenClaw",
  pi: "pi",
  qwen: "Qwen Code",
  agy: "agy",
  deepseek: "DeepSeek Harness",
  grok: "Grok",
  cursor: "Cursor",
  zcode: "ZCode",
};

const emptySessionSourceMap = (): Record<SessionSource, number> =>
  Object.fromEntries(SESSION_SOURCES.map((source) => [source, 0])) as Record<SessionSource, number>;

const defaultSourceLabel = (source: SessionSource): string =>
  DEFAULT_SOURCE_LABELS[source] ?? source;

const formatHourlyLabel = (hour: number): string => {
  if (hour === 0) return "12am";
  if (hour < 12) return `${hour}am`;
  if (hour === 12) return "12pm";
  return `${hour - 12}pm`;
};

const toNumericRecord = (value: unknown): Record<string, number> => {
  if (!isObjectRecord(value)) return {};

  const next: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!isFiniteNumber(raw)) continue;
    next[key] = raw;
  }
  return next;
};

const compactSessionSourceMap = (
  map: SharePayload["dailyAgentTokensByDate"],
): SharePayload["dailyAgentTokensByDate"] => {
  const next: SharePayload["dailyAgentTokensByDate"] = {};

  for (const [date, row] of Object.entries(map)) {
    const compactRow = Object.fromEntries(
      Object.entries(row).filter(([, numericValue]) => numericValue !== 0),
    ) as Record<SessionSource, number>;
    next[date] = compactRow;
  }

  return next;
};

const compactDailyModelMap = (
  map: SharePayload["dailyModelCostsByDate"],
): SharePayload["dailyModelCostsByDate"] => {
  const next: SharePayload["dailyModelCostsByDate"] = {};

  for (const [date, row] of Object.entries(map)) {
    next[date] = Object.fromEntries(
      Object.entries(row).filter(([, numericValue]) => numericValue !== 0),
    );
  }

  return next;
};

const normalizeSessionSourceRow = (row: unknown): Record<SessionSource, number> => {
  const rawValues = toNumericRecord(row);
  const normalized = emptySessionSourceMap();

  for (const source of SESSION_SOURCES) {
    const rawValue = rawValues[source];
    if (isFiniteNumber(rawValue)) {
      normalized[source] = rawValue;
    }
  }

  return normalized;
};

const normalizeDailySessionSourceMap = (
  map: unknown,
): Record<string, Record<SessionSource, number>> => {
  if (!isObjectRecord(map)) return {};

  const next: Record<string, Record<SessionSource, number>> = {};
  for (const [date, row] of Object.entries(map)) {
    next[date] = normalizeSessionSourceRow(row);
  }
  return next;
};

const normalizeDailyModelMap = (map: unknown): Record<string, Record<string, number>> => {
  if (!isObjectRecord(map)) return {};

  const next: Record<string, Record<string, number>> = {};
  for (const [date, row] of Object.entries(map)) {
    next[date] = toNumericRecord(row);
  }
  return next;
};

const normalizeTimelineRow = (
  row: SharePayload["timeline"][number],
): SharePayload["timeline"][number] => ({
  ...row,
  durationMs: isFiniteNumber(row.durationMs) ? row.durationMs : 0,
  messages: isFiniteNumber(row.messages) ? row.messages : 0,
  toolCalls: isFiniteNumber(row.toolCalls) ? row.toolCalls : 0,
});

const normalizeSharePayload = (value: SharePayload): SharePayload => {
  const normalizedAgentBreakdown: SharePayload["agentBreakdown"] = value.agentBreakdown.map((entry) => ({
    source: entry.source,
    label:
      typeof entry.label === "string" && entry.label.trim().length > 0
        ? entry.label
        : defaultSourceLabel(entry.source),
    tokens: entry.tokens,
    sessions: entry.sessions,
    costUsd: entry.costUsd,
  }));

  const normalizedHourlyBreakdown: SharePayload["hourlyBreakdown"] = value.hourlyBreakdown.map((entry) => ({
    hour: entry.hour,
    label:
      typeof entry.label === "string" && entry.label.trim().length > 0
        ? entry.label
        : formatHourlyLabel(entry.hour),
    sessions: entry.sessions,
    tokens: entry.tokens,
    costUsd: entry.costUsd,
    durationMs: isFiniteNumber(entry.durationMs) ? entry.durationMs : 0,
    byAgent: entry.byAgent.map((agentEntry) => ({
      source: agentEntry.source,
      label:
        typeof agentEntry.label === "string" && agentEntry.label.trim().length > 0
          ? agentEntry.label
          : defaultSourceLabel(agentEntry.source),
      sessions: agentEntry.sessions,
      tokens: agentEntry.tokens,
      costUsd: agentEntry.costUsd,
    })),
  }));

  const {
    notes: rawNotes,
    reposMasked,
    cloud: rawCloud,
    gaps: rawGaps,
    activeTimeMs,
    prompts: rawPrompts,
    known: rawKnown,
    totalMessages,
    sessionUnit,
    activityUnit,
    recap: rawRecap,
    ...rest
  } = value;
  const known = sanitizeKnown(rawKnown);
  const recap = sanitizeRecap(rawRecap);
  const prompts =
    isObjectRecord(rawPrompts) && isFiniteNumber(rawPrompts.count) && rawPrompts.count > 0
      ? {
          count: Math.round(rawPrompts.count),
          words: isFiniteNumber(rawPrompts.words) ? Math.max(0, Math.round(rawPrompts.words)) : 0,
          longest: isFiniteNumber(rawPrompts.longest) ? Math.max(0, Math.round(rawPrompts.longest)) : 0,
        }
      : null;
  const notes = sanitizeNotes(rawNotes);
  const cloud = sanitizeCloud(rawCloud);
  const gaps = sanitizeGaps(rawGaps);
  return {
    ...rest,
    ...(notes ? { notes } : {}),
    ...(cloud ? { cloud } : {}),
    ...(gaps ? { gaps } : {}),
    ...(isFiniteNumber(activeTimeMs) && activeTimeMs > 0 ? { activeTimeMs } : {}),
    ...(prompts ? { prompts } : {}),
    ...(reposMasked === true ? { reposMasked: true } : {}),
    ...(known ? { known } : {}),
    ...(isFiniteNumber(totalMessages) && totalMessages > 0 ? { totalMessages: Math.round(totalMessages) } : {}),
    ...(sessionUnit === "conversations" ? { sessionUnit } : {}),
    ...(activityUnit === "conversations" || activityUnit === "messages" ? { activityUnit } : {}),
    ...(recap ? { recap } : {}),
    agentBreakdown: normalizedAgentBreakdown,
    timeline: value.timeline.map((entry) => normalizeTimelineRow(entry)),
    dailyAgentTokensByDate: normalizeDailySessionSourceMap(value.dailyAgentTokensByDate),
    dailyAgentCostsByDate: normalizeDailySessionSourceMap(value.dailyAgentCostsByDate),
    dailyModelCostsByDate: normalizeDailyModelMap(value.dailyModelCostsByDate),
    mostExpensiveDay: value.mostExpensiveDay ? normalizeTimelineRow(value.mostExpensiveDay) : null,
    hourlyBreakdown: normalizedHourlyBreakdown,
  };
};

const compactSharePayload = (payload: SharePayload): SharePayload => {
  const compactAgentBreakdown = payload.agentBreakdown.map((entry) => {
    const compactEntry: Record<string, unknown> = {
      source: entry.source,
      tokens: entry.tokens,
      sessions: entry.sessions,
      costUsd: entry.costUsd,
    };

    if (entry.label !== defaultSourceLabel(entry.source)) {
      compactEntry.label = entry.label;
    }

    return compactEntry as SharePayload["agentBreakdown"][number];
  });

  const compactTimeline = payload.timeline.map((entry) => {
    const compactEntry: Record<string, unknown> = {
      date: entry.date,
      tokens: entry.tokens,
      sessions: entry.sessions,
      costUsd: entry.costUsd,
    };

    if (entry.durationMs !== 0) {
      compactEntry.durationMs = entry.durationMs;
    }
    if (entry.messages !== 0) {
      compactEntry.messages = entry.messages;
    }
    if (entry.toolCalls !== 0) {
      compactEntry.toolCalls = entry.toolCalls;
    }

    return compactEntry as SharePayload["timeline"][number];
  });

  const compactMostExpensiveDay = payload.mostExpensiveDay
    ? ({
        date: payload.mostExpensiveDay.date,
        tokens: payload.mostExpensiveDay.tokens,
        sessions: payload.mostExpensiveDay.sessions,
        costUsd: payload.mostExpensiveDay.costUsd,
        ...(payload.mostExpensiveDay.durationMs !== 0
          ? { durationMs: payload.mostExpensiveDay.durationMs }
          : {}),
        ...(payload.mostExpensiveDay.messages !== 0
          ? { messages: payload.mostExpensiveDay.messages }
          : {}),
        ...(payload.mostExpensiveDay.toolCalls !== 0
          ? { toolCalls: payload.mostExpensiveDay.toolCalls }
          : {}),
      } as SharePayload["mostExpensiveDay"])
    : null;

  const compactHourlyBreakdown = payload.hourlyBreakdown.map((entry) => {
    const compactEntry: Record<string, unknown> = {
      hour: entry.hour,
      sessions: entry.sessions,
      tokens: entry.tokens,
      costUsd: entry.costUsd,
      byAgent: entry.byAgent.map((agentEntry) => {
        const compactAgentEntry: Record<string, unknown> = {
          source: agentEntry.source,
          sessions: agentEntry.sessions,
          tokens: agentEntry.tokens,
          costUsd: agentEntry.costUsd,
        };

        if (agentEntry.label !== defaultSourceLabel(agentEntry.source)) {
          compactAgentEntry.label = agentEntry.label;
        }

        return compactAgentEntry as unknown as SharePayloadHourlyAgentBreakdown;
      }),
    };

    if (entry.label !== formatHourlyLabel(entry.hour)) {
      compactEntry.label = entry.label;
    }

    if (entry.durationMs !== 0) {
      compactEntry.durationMs = entry.durationMs;
    }

    return compactEntry as SharePayload["hourlyBreakdown"][number];
  });

  return {
    ...payload,
    agentBreakdown: compactAgentBreakdown,
    timeline: compactTimeline,
    dailyAgentTokensByDate: compactSessionSourceMap(payload.dailyAgentTokensByDate),
    dailyAgentCostsByDate: compactSessionSourceMap(payload.dailyAgentCostsByDate),
    dailyModelCostsByDate: compactDailyModelMap(payload.dailyModelCostsByDate),
    mostExpensiveDay: compactMostExpensiveDay,
    hourlyBreakdown: compactHourlyBreakdown,
  };
};

const compactShareSummaryPayload = (payload: ShareSummaryPayload): ShareSummaryPayload => ({
  ...payload,
  topAgents: payload.topAgents.map((entry) => {
    const compactEntry: Record<string, unknown> = {
      source: entry.source,
      percentage: entry.percentage,
      tokens: entry.tokens,
    };
    if (entry.label !== defaultSourceLabel(entry.source)) {
      compactEntry.label = entry.label;
    }
    return compactEntry as unknown as ShareSummaryPayload["topAgents"][number];
  }),
});

const computeLongestStreakDays = (timeline: SharePayload["timeline"]): number => {
  const activeDayTimestamps = Array.from(
    new Set(
      timeline
        .filter((entry) => entry.sessions > 0)
        .map((entry) => Date.parse(`${entry.date}T00:00:00Z`))
        .filter((timestamp) => Number.isFinite(timestamp)),
    ),
  ).sort((left, right) => left - right);

  if (activeDayTimestamps.length === 0) return 0;

  let longest = 1;
  let current = 1;
  for (let index = 1; index < activeDayTimestamps.length; index += 1) {
    const previous = activeDayTimestamps[index - 1];
    const currentValue = activeDayTimestamps[index];
    if (currentValue - previous === ONE_DAY_MS) {
      current += 1;
      longest = Math.max(longest, current);
      continue;
    }

    current = 1;
  }

  return longest;
};

export const toShareSummaryPayload = (payload: SharePayload): ShareSummaryPayload => {
  const tokenTotal = payload.agentBreakdown.reduce((sum, entry) => sum + Math.max(0, entry.tokens), 0);
  const sessionTotal = payload.agentBreakdown.reduce((sum, entry) => sum + Math.max(0, entry.sessions), 0);
  const useTokens = tokenTotal > 0;
  const denominator = useTokens ? tokenTotal : sessionTotal;

  const topAgents = payload.agentBreakdown
    .filter((entry) => entry.tokens > 0 || entry.sessions > 0)
    .sort((left, right) => {
      if (right.tokens !== left.tokens) return right.tokens - left.tokens;
      if (right.sessions !== left.sessions) return right.sessions - left.sessions;
      return right.costUsd - left.costUsd;
    })
    .slice(0, 3)
    .map((entry) => {
      const baseValue = useTokens ? entry.tokens : entry.sessions;
      const percentage =
        denominator > 0 ? roundToOneDecimal(clampPercentage((baseValue / denominator) * 100)) : 0;

      return {
        source: entry.source,
        label: entry.label,
        percentage,
        tokens: Math.max(0, entry.tokens),
      } satisfies ShareSummaryAgentRow;
    });

  return {
    v: 1,
    range: payload.range,
    dateFrom: payload.dateFrom,
    dateTo: payload.dateTo,
    totalSessions: payload.totalSessions,
    totalCostUsd: payload.totalCostUsd,
    totalTokens: payload.totalTokens,
    totalToolCalls: payload.totalToolCalls,
    activeDays: payload.activeDays,
    dateSpanDays: payload.dateSpanDays,
    longestStreakDays: computeLongestStreakDays(payload.timeline),
    topAgents,
  };
};

export const encodeShareData = (payload: SharePayload): string =>
  compressToEncodedURIComponent(
    JSON.stringify(isSharePayload(payload) ? compactSharePayload(payload) : payload),
  );

export const encodeShareSummaryData = (payload: ShareSummaryPayload): string =>
  compressToEncodedURIComponent(
    JSON.stringify(isShareSummaryPayload(payload) ? compactShareSummaryPayload(payload) : payload),
  );

/** Checks and cleans a payload object (as built by an agent or the converter). */
export const sanitizeSharePayload = (value: unknown): SharePayload | null =>
  isSharePayload(value) ? normalizeSharePayload(value) : null;

export const sourceLabels = (): Record<SessionSource, string> => ({ ...DEFAULT_SOURCE_LABELS });

export const decodeShareData = (hash: string): SharePayload | null => {
  if (typeof hash !== "string" || hash.length === 0) return null;

  const encoded = hash.startsWith("#") ? hash.slice(1) : hash;
  if (encoded.length === 0) return null;

  const decompressed = decompressFromEncodedURIComponent(encoded);
  if (!decompressed) return null;

  try {
    const parsed: unknown = JSON.parse(decompressed);
    if (!isSharePayload(parsed)) return null;
    return normalizeSharePayload(parsed);
  } catch {
    return null;
  }
};

export const decodeShareSummaryData = (encoded: string): ShareSummaryPayload | null => {
  if (typeof encoded !== "string" || encoded.length === 0) return null;

  const normalized = encoded.replaceAll(" ", "+");
  const decompressed = decompressFromEncodedURIComponent(normalized);
  if (!decompressed) return null;

  try {
    const parsed: unknown = JSON.parse(decompressed);
    if (!isShareSummaryPayload(parsed)) return null;

    const longestStreakDays = Math.max(
      0,
      Math.round(
        isFiniteNumber((parsed as { longestStreakDays?: unknown }).longestStreakDays)
          ? ((parsed as { longestStreakDays: number }).longestStreakDays ?? 0)
          : 0,
      ),
    );

    return {
      ...parsed,
      topAgents: parsed.topAgents.map((entry) => ({
        ...entry,
        label:
          typeof entry.label === "string" && entry.label.trim().length > 0
            ? entry.label
            : defaultSourceLabel(entry.source),
      })),
      longestStreakDays,
    };
  } catch {
    return null;
  }
};
