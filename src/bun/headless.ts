// Headless access to the wrapped: scan logs, build the payload, summarise it
// for agents, and publish a share link. Used by `ai-wrapped stats|share`.

import { SESSION_SOURCES } from "../shared/schema";
import {
  buildSharePayload,
  codingStatus,
  isWrappedRange,
  modelKeys,
  resolveDateRange,
  type WrappedRange,
} from "../shared/buildPayload";
import { encodeShareData, NOTE_STORY_IDS, sanitizeCloud, sanitizeNotes, sanitizeRecap, type CloudUsage, type Recap, type SharePayload, type ShareNotes } from "../shared/shareData";
import { resolveAggregationTimeZone } from "./aggregator";
import { getDailyTimelineFromStore, getDashboardSummaryFromStore } from "./queries";
import { runScan } from "./scan";
import { createShareLink, SHARE_ORIGIN } from "./share";
import { findLogGaps } from "./coverage";
import { dailyStoreMissingActiveDimension, dailyStoreMissingHourDimension, dailyStoreMissingRepoDimension, readDailyStore } from "./store";

export const parseRange = (value: string | undefined): WrappedRange => {
  if (!value) return `year:${new Date().getFullYear()}`;
  const normalized = /^\d{4}$/.test(value) ? `year:${value}` : value;
  if (!isWrappedRange(normalized)) {
    throw new Error(`Unknown range "${value}". Use a year (2026), last7, last30, last90 or last365.`);
  }
  return normalized;
};

export const loadPayload = async (range: WrappedRange, options: { scan?: boolean } = {}): Promise<SharePayload> => {
  const payload = await buildPayloadFromStore(range, options);
  const daily = await readDailyStore();
  const claudeFrom =
    Object.keys(daily)
      .filter((day) => (daily[day]?.bySource.claude?.sessions ?? 0) > 0)
      .sort()[0] ?? null;
  const gaps = await findLogGaps(payload, new Date(), claudeFrom);
  return gaps.length > 0 ? { ...payload, gaps } : payload;
};

const buildPayloadFromStore = async (range: WrappedRange, options: { scan?: boolean }): Promise<SharePayload> => {
  if (options.scan !== false) {
    const fullScan =
    (await dailyStoreMissingRepoDimension()) ||
    (await dailyStoreMissingHourDimension()) ||
    (await dailyStoreMissingActiveDimension());
    await runScan({ fullScan, timeZone: resolveAggregationTimeZone() });
  }
  const { dateFrom, dateTo } = resolveDateRange(range);
  const [summary, timeline, ...bySource] = await Promise.all([
    getDashboardSummaryFromStore(dateFrom, dateTo),
    getDailyTimelineFromStore(dateFrom, dateTo),
    ...SESSION_SOURCES.map((source) => getDailyTimelineFromStore(dateFrom, dateTo, source)),
  ]);
  const models = modelKeys(summary.byModel);
  const byModel = await Promise.all(models.map((model) => getDailyTimelineFromStore(dateFrom, dateTo, undefined, model)));
  return buildSharePayload({
    range,
    dateFrom,
    dateTo,
    summary,
    timeline,
    timelineBySource: bySource.map((rows, i) => ({ source: SESSION_SOURCES[i], rows })),
    timelineByModel: byModel.map((rows, i) => ({ model: models[i], rows })),
  });
};

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const pct = (part: number, whole: number) => (whole > 0 ? round((part / whole) * 100, 1) : 0);

/** Which stories a share will show (and therefore which notes are used). */
export const storiesFor = (payload: SharePayload): string[] =>
  NOTE_STORY_IDS.filter((id) => {
    if (id === "repos") return payload.topRepos.length > 0;
    if (id === "prompts") return (payload.prompts?.count ?? 0) > 0;
    if (id === "topics") return (payload.recap?.topics?.length ?? 0) > 0;
    if (id === "highlights") return (payload.recap?.achievements?.length ?? 0) + (payload.recap?.projects?.length ?? 0) > 0;
    if (id === "archetype") return Boolean(payload.recap?.archetype) || (payload.recap?.insights?.length ?? 0) > 0;
    if (id === "portrait") return Boolean(payload.recap?.portrait);
    if (id === "cloud") return (payload.cloud?.length ?? 0) > 0;
    if (id === "hours") return payload.hourlyBreakdown.some((row) => row.sessions > 0 || row.tokens > 0);
    return true;
  });

/** Compact, agent-readable summary. Small enough to paste into a prompt. */
export const digest = (payload: SharePayload, options: { repos?: boolean } = {}) => {
  const peak = payload.hourlyBreakdown.reduce<SharePayload["hourlyBreakdown"][number] | null>(
    (best, row) => (!best || row.tokens > best.tokens ? row : best),
    null,
  );
  const agentTokens = payload.agentBreakdown.reduce((sum, row) => sum + row.tokens, 0);
  const modelTokens = payload.modelBreakdown.reduce((sum, row) => sum + row.tokens, 0);
  return {
    range: payload.range,
    dateFrom: payload.dateFrom,
    dateTo: payload.dateTo,
    totals: {
      sessions: payload.totalSessions,
      tokens: payload.totalTokens,
      costUsd: round(payload.totalCostUsd),
      toolCalls: payload.totalToolCalls,
      // Sum of session durations (parallel sessions add up) …
      hours: round(payload.totalDurationMs / 3_600_000, 1),
      // … and wall-clock time with any session running; sum / wall-clock = usual parallelism.
      activeHours: payload.activeTimeMs ? round(payload.activeTimeMs / 3_600_000, 1) : null,
      parallelSessions: payload.activeTimeMs ? round(payload.totalDurationMs / payload.activeTimeMs, 1) : null,
      prompts: payload.prompts ? { ...payload.prompts, averageWords: round(payload.prompts.words / payload.prompts.count, 1) } : null,
      activeDays: payload.activeDays,
      daysInRange: payload.dateSpanDays,
      currentStreakDays: payload.currentStreakDays,
      averageSessionMinutes: round(payload.averageSessionDurationMs / 60_000, 1),
      longestSessionMinutes: round(payload.longestSessionEstimateMs / 60_000, 1),
    },
    topModels: payload.modelBreakdown.slice(0, 5).map((row) => ({
      model: row.model,
      tokenSharePercent: pct(row.tokens, modelTokens),
      sessions: row.sessions,
      costUsd: round(row.costUsd),
    })),
    agents: [...payload.agentBreakdown]
      .sort((a, b) => b.tokens - a.tokens)
      .map((row) => ({
        agent: row.label,
        tokenSharePercent: pct(row.tokens, agentTokens),
        sessions: row.sessions,
        costUsd: round(row.costUsd),
      })),
    spend: {
      totalUsd: round(payload.totalCostUsd),
      dailyAverageUsd: round(payload.dailyAverageCostUsd),
      mostExpensiveDay: payload.mostExpensiveDay
        ? { date: payload.mostExpensiveDay.date, costUsd: round(payload.mostExpensiveDay.costUsd) }
        : null,
    },
    activity: {
      busiestDay: payload.busiestSingleDay,
      busiestWeekday: payload.busiestDayOfWeek || null,
      weekendSessionPercent: payload.weekendSessionPercent,
    },
    hours: peak
      ? {
          peakHour: peak.label,
          status: codingStatus(peak.hour).label,
          sessionsMidnightTo6am: payload.hourlyBreakdown.filter((r) => r.hour < 6).reduce((s, r) => s + r.sessions, 0),
        }
      : null,
    reposHidden: payload.reposMasked === true,
    // Agents that delete old sessions: their numbers only start at `since`.
    logGaps: (payload.gaps ?? []).map((gap) => ({
      agent: gap.source === "claude" ? "Claude Code" : gap.source,
      keepsDays: gap.retentionDays,
      dataStarts: gap.since,
      note:
        gap.source === "claude"
          ? `Claude Code deletes sessions older than ${gap.retentionDays} days (cleanupPeriodDays in ~/.claude/settings.json), so its numbers before ${gap.since} are missing. Raising cleanupPeriodDays (e.g. 3650) keeps future sessions; it can't bring back deleted ones.`
          : `Logs before ${gap.since} are missing.`,
    })),
    cloud: payload.cloud ?? [],
    topRepos:
      options.repos === false
        ? "hidden"
        : payload.topRepos.slice(0, 5).map((row) => ({
            repo: row.repo,
            sessions: row.sessions,
            hours: round(row.durationMs / 3_600_000, 1),
            costUsd: round(row.costUsd),
          })),
    stories: storiesFor(payload),
  };
};

/** Totals from chat apps / API dashboards: { "sources": [{ label, kind, tokens, conversations?, costUsd?, estimated? }] }. */
export const readCloud = async (source: string | undefined): Promise<CloudUsage[] | undefined> => {
  if (!source) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(await Bun.file(source).text());
  } catch {
    throw new Error('Cloud usage must be JSON: { "sources": [{ "label": "claude.ai", "kind": "chat", "tokens": 1200000 }] }');
  }
  const cloud = sanitizeCloud(raw);
  if (!cloud) throw new Error("Cloud usage needs at least one source with a label and a token count.");
  return cloud;
};

/** Recap parts an agent can add in its notes file (top level or under "recap"). */
const RECAP_KEYS = ["portrait", "archetype", "topics", "achievements", "projects", "insights"] as const;

/**
 * The agent's notes file: per-slide notes, plus optional recap parts such as a
 * prompting portrait (only written with the user's consent).
 */
export const readNotesFile = async (
  source: string | undefined,
  author: string | undefined,
): Promise<{ notes?: ShareNotes; recap?: Recap }> => {
  if (!source) return {};
  const text = source === "-" ? await Bun.stdin.text() : await Bun.file(source).text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Notes must be JSON: { \"author\": \"...\", \"stories\": { \"intro\": \"...\" } }");
  }
  const object = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  // Accept both { author, stories: {...} } and a flat { intro: "...", ... }.
  const stories = typeof object.stories === "object" && object.stories !== null ? object.stories : object;
  const notes = sanitizeNotes({ author: author ?? object.author, lang: object.lang, stories });
  const recapSource = typeof object.recap === "object" && object.recap !== null ? (object.recap as Record<string, unknown>) : object;
  const recap = sanitizeRecap(Object.fromEntries(RECAP_KEYS.map((key) => [key, recapSource[key]])));
  if (!notes && !recap) throw new Error("Notes need an author (--author or \"author\") and at least one story note.");
  return { ...(notes ? { notes } : {}), ...(recap ? { recap } : {}) };
};

export const readNotes = async (source: string | undefined, author: string | undefined): Promise<ShareNotes | undefined> =>
  (await readNotesFile(source, author)).notes;

/**
 * A private link: the data rides in the URL fragment (after #), which browsers
 * never send to the server. Nothing is uploaded or stored.
 */
export const privateLink = (payload: SharePayload): string => `${SHARE_ORIGIN}/share#${encodeShareData(payload)}`;

export const publish = async (
  payload: SharePayload,
  options: { expiresInDays?: number } = {},
): Promise<{ url: string; shortLink: boolean; note?: string; deleteToken?: string; expiresAt?: string | null }> => {
  const encoded = encodeShareData(payload);
  const created = await createShareLink(encoded, undefined, options);
  if ("url" in created) return { ...created, shortLink: true };
  return {
    url: `${SHARE_ORIGIN}/share#${encoded}`,
    shortLink: false,
    note: `${created.error} Using a self-contained link instead.`,
  };
};
