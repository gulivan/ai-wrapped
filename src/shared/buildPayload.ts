// Pure builder for the wrapped payload. Shared by the desktop view (data over
// RPC) and the headless CLI (data straight from the store).

import { SESSION_SOURCES, type DailyAggregate, type DashboardSummary, type SessionSource, type TokenUsage } from "./schema";
import type { SharePayload } from "./shareData";

const ONE_DAY_MS = 86_400_000;
const MIN_SELECTABLE_YEAR = 2024;
const LOOKBACK_DAYS = { last7: 7, last30: 30, last90: 90, last365: 365 } as const;
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export const SOURCE_NAMES: Record<SessionSource, string> = {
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

export type WrappedRange = keyof typeof LOOKBACK_DAYS | `year:${number}`;

export const isWrappedRange = (value: string): value is WrappedRange =>
  value in LOOKBACK_DAYS || /^year:\d{4}$/.test(value);

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

const daysAgoISO = (daysAgo: number, now = new Date()): string => {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);
  return isoDay(date);
};

export const rangeOptions = (now = new Date()): Array<{ value: WrappedRange; label: string }> => {
  const thisYear = now.getFullYear();
  const options: Array<{ value: WrappedRange; label: string }> = [
    { value: "last7", label: "Last 7 days" },
    { value: "last30", label: "Last 30 days" },
    { value: "last90", label: "Last 90 days" },
    { value: "last365", label: "Last 365 days" },
  ];
  for (let year = thisYear; year >= MIN_SELECTABLE_YEAR; year -= 1) {
    options.push({ value: `year:${year}`, label: year === thisYear ? `${year} (this year)` : String(year) });
  }
  return options;
};

export const resolveDateRange = (range: WrappedRange, now = new Date()): { dateFrom: string; dateTo: string } => {
  const today = isoDay(now);
  const lookback = LOOKBACK_DAYS[range as keyof typeof LOOKBACK_DAYS];
  if (typeof lookback === "number") return { dateFrom: daysAgoISO(lookback - 1, now), dateTo: today };
  const year = Number(range.slice(5));
  if (!Number.isInteger(year)) return { dateFrom: daysAgoISO(364, now), dateTo: today };
  return { dateFrom: `${year}-01-01`, dateTo: year === now.getFullYear() ? today : `${year}-12-31` };
};

export const tokenTotal = (tokens: TokenUsage): number =>
  tokens.inputTokens + tokens.outputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens + tokens.reasoningTokens;

const rangeLengthDays = (dateFrom: string, dateTo: string): number => {
  const from = Date.parse(`${dateFrom}T00:00:00Z`);
  const to = Date.parse(`${dateTo}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return 0;
  return Math.floor((to - from) / ONE_DAY_MS) + 1;
};

const currentStreak = (active: Set<string>, dateFrom: string, dateTo: string) => {
  const from = Date.parse(`${dateFrom}T00:00:00Z`);
  const to = Date.parse(`${dateTo}T00:00:00Z`);
  let days = 0;
  let startDate: string | null = null;
  if (Number.isNaN(from) || Number.isNaN(to)) return { days, startDate };
  for (let day = to; day >= from; day -= ONE_DAY_MS) {
    const key = new Date(day).toISOString().slice(0, 10);
    if (!active.has(key)) break;
    days += 1;
    startDate = key;
  }
  return { days, startDate };
};

/** Model names worth fetching per-model timelines for. */
export const modelKeys = (models: DashboardSummary["byModel"]): string[] => {
  const seen = new Set<string>();
  return models.map((entry) => entry.model).filter((model) => model.trim() && !seen.has(model) && seen.add(model));
};

export interface PayloadInput {
  range: WrappedRange;
  dateFrom: string;
  dateTo: string;
  summary: DashboardSummary;
  timeline: DailyAggregate[];
  timelineBySource: Array<{ source: SessionSource; rows: DailyAggregate[] }>;
  timelineByModel: Array<{ model: string; rows: DailyAggregate[] }>;
}

export const buildSharePayload = (input: PayloadInput): SharePayload => {
  const { range, dateFrom, dateTo, summary } = input;
  const timeline = input.timeline
    .map((entry) => ({
      date: entry.date,
      sessions: entry.sessionCount,
      tokens: tokenTotal(entry.tokens),
      costUsd: entry.costUsd,
      durationMs: entry.totalDurationMs,
      messages: entry.messageCount,
      toolCalls: entry.toolCallCount,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const spanDays = rangeLengthDays(dateFrom, dateTo);
  const active = new Set(timeline.filter((p) => p.sessions > 0).map((p) => p.date));
  const streak = currentStreak(active, dateFrom, dateTo);
  const totalTokens = tokenTotal(summary.totals.tokens);

  const dailyAgentTokensByDate: SharePayload["dailyAgentTokensByDate"] = {};
  const dailyAgentCostsByDate: SharePayload["dailyAgentCostsByDate"] = {};
  const emptySources = () => Object.fromEntries(SESSION_SOURCES.map((s) => [s, 0])) as Record<SessionSource, number>;
  for (const { source, rows } of input.timelineBySource) {
    for (const row of rows) {
      (dailyAgentTokensByDate[row.date] ??= emptySources())[source] = tokenTotal(row.tokens);
      (dailyAgentCostsByDate[row.date] ??= emptySources())[source] = row.costUsd;
    }
  }
  const dailyModelCostsByDate: SharePayload["dailyModelCostsByDate"] = {};
  for (const { model, rows } of input.timelineByModel) {
    for (const row of rows) (dailyModelCostsByDate[row.date] ??= {})[model] = row.costUsd;
  }

  const weekdayTotals = [0, 0, 0, 0, 0, 0, 0];
  let weekendSessions = 0;
  let allSessions = 0;
  for (const p of timeline) {
    const day = new Date(`${p.date}T00:00:00Z`).getUTCDay();
    weekdayTotals[day] += p.sessions;
    allSessions += p.sessions;
    if (day === 0 || day === 6) weekendSessions += p.sessions;
  }
  const busiest = timeline.reduce<(typeof timeline)[number] | null>((best, p) => (!best || p.tokens > best.tokens ? p : best), null);
  const mostExpensive = timeline.reduce<(typeof timeline)[number] | null>(
    (best, p) => (!best || p.costUsd > best.costUsd ? p : best),
    null,
  );

  return {
    v: 1,
    range,
    dateFrom,
    dateTo,
    totalSessions: summary.totals.sessions,
    totalCostUsd: summary.totals.costUsd,
    totalTokens,
    totalToolCalls: summary.totals.toolCalls,
    totalDurationMs: summary.totals.durationMs,
    ...(summary.totals.activeTimeMs ? { activeTimeMs: summary.totals.activeTimeMs } : {}),
    ...(summary.totals.prompts && summary.totals.prompts.count > 0 ? { prompts: summary.totals.prompts } : {}),
    averageSessionDurationMs: summary.totals.sessions > 0 ? summary.totals.durationMs / summary.totals.sessions : 0,
    longestSessionEstimateMs: timeline.reduce((max, p) => (p.sessions > 0 ? Math.max(max, p.durationMs / p.sessions) : max), 0),
    currentStreakDays: streak.days,
    currentStreakStartDate: streak.startDate,
    activeDays: active.size,
    dateSpanDays: spanDays,
    modelBreakdown: summary.byModel
      .map((entry) => ({ model: entry.model, sessions: entry.sessions, tokens: tokenTotal(entry.tokens), costUsd: entry.costUsd }))
      .filter((entry) => entry.sessions > 0 || entry.tokens > 0 || entry.costUsd > 0)
      .sort((a, b) => b.tokens - a.tokens || b.sessions - a.sessions || b.costUsd - a.costUsd),
    agentBreakdown: SESSION_SOURCES.map((source) => ({
      source,
      label: SOURCE_NAMES[source],
      sessions: summary.byAgent[source].sessions,
      tokens: tokenTotal(summary.byAgent[source].tokens),
      costUsd: summary.byAgent[source].costUsd,
    })).filter((entry) => entry.sessions > 0 || entry.tokens > 0 || entry.costUsd > 0),
    timeline,
    dailyAgentTokensByDate,
    dailyAgentCostsByDate,
    dailyModelCostsByDate,
    dailyAverageCostUsd: spanDays > 0 ? summary.totals.costUsd / spanDays : 0,
    mostExpensiveDay: mostExpensive,
    topRepos: (summary.topRepos ?? []).slice(0, 8).map((entry) => ({
      repo: entry.repo,
      sessions: entry.sessions,
      tokens: entry.tokens,
      costUsd: entry.costUsd,
      durationMs: entry.durationMs,
    })),
    hourlyBreakdown: (summary.hourlyBreakdown ?? []).map((entry) => ({
      hour: entry.hour,
      label: entry.hour === 0 ? "12am" : entry.hour < 12 ? `${entry.hour}am` : entry.hour === 12 ? "12pm" : `${entry.hour - 12}pm`,
      sessions: entry.sessions,
      tokens: tokenTotal(entry.tokens),
      costUsd: entry.costUsd,
      durationMs: entry.durationMs,
      byAgent: entry.byAgent.map((a) => ({
        source: a.source,
        label: SOURCE_NAMES[a.source],
        sessions: a.sessions,
        tokens: tokenTotal(a.tokens),
        costUsd: a.costUsd,
      })),
    })),
    weekendSessionPercent: allSessions > 0 ? Math.round((weekendSessions / allSessions) * 100) : 0,
    busiestDayOfWeek: allSessions > 0 ? DAY_NAMES[weekdayTotals.indexOf(Math.max(...weekdayTotals))] : "",
    busiestSingleDay: busiest && busiest.tokens > 0 ? { date: busiest.date, tokens: busiest.tokens } : null,
  };
};

/** Coding "status" from the busiest hour, used by the hours story and the CLI. */
export type CodingStatusId = "nightOwl" | "earlyBird" | "morning" | "afternoon" | "evening";

/** English label and line (for the agent digest); the UI translates by `id`. */
export const codingStatus = (peakHour: number): { id: CodingStatusId; label: string; line: string } => {
  if (peakHour >= 22 || peakHour <= 3) return { id: "nightOwl", label: "Night Owl", line: "Your best work happens while the world sleeps." };
  if (peakHour <= 8) return { id: "earlyBird", label: "Early Bird", line: "You ship before most people find their coffee." };
  if (peakHour <= 11) return { id: "morning", label: "Morning Grinder", line: "Mornings are when you hit your stride." };
  if (peakHour <= 17) return { id: "afternoon", label: "Afternoon Builder", line: "Your focus peaks after lunch." };
  return { id: "evening", label: "Evening Hacker", line: "Sunset sessions are your thing." };
};
