import {
  EMPTY_TOKEN_USAGE,
  SESSION_SOURCES,
  type DailyAggregate,
  type DashboardSummary,
  type HourlyBreakdownEntry,
  type SessionSource,
  type TokenUsage,
} from "../shared/schema";
import { buildTopRepos } from "./dashboardSummary";
import { countActiveMinutes } from "./activeMinutes";
import { addPromptStats, emptyPromptStats } from "./promptWords";
import { createEmptyDayStats, readDailyStore, type DayStats } from "./store";

// Read-side queries over ~/.ai-wrapped/daily.json. No Electrobun imports, so
// the CLI can use them headless.

const addDayStats = (target: DayStats, source: DayStats): void => {
  target.sessions += source.sessions;
  target.messages += source.messages;
  target.toolCalls += source.toolCalls;
  target.inputTokens += source.inputTokens;
  target.outputTokens += source.outputTokens;
  target.cacheReadTokens += source.cacheReadTokens;
  target.cacheWriteTokens += source.cacheWriteTokens;
  target.reasoningTokens += source.reasoningTokens;
  target.costUsd += source.costUsd;
  target.durationMs += source.durationMs;
};

const toTokenUsage = (stats: DayStats): TokenUsage => ({
  inputTokens: stats.inputTokens,
  outputTokens: stats.outputTokens,
  cacheReadTokens: stats.cacheReadTokens,
  cacheWriteTokens: stats.cacheWriteTokens,
  reasoningTokens: stats.reasoningTokens,
});

const createEmptyByAgent = (): DashboardSummary["byAgent"] =>
  Object.fromEntries(
    SESSION_SOURCES.map((source) => [source, { sessions: 0, events: 0, tokens: { ...EMPTY_TOKEN_USAGE }, costUsd: 0 }]),
  ) as DashboardSummary["byAgent"];

const isInDateRange = (date: string, dateFrom?: string, dateTo?: string): boolean => {
  if (dateFrom && date < dateFrom) return false;
  if (dateTo && date > dateTo) return false;
  return true;
};

export const getDailyTimelineFromStore = async (
  dateFrom: string,
  dateTo: string,
  source?: SessionSource,
  model?: string,
): Promise<DailyAggregate[]> => {
  const daily = await readDailyStore();
  const dates = Object.keys(daily).sort((a, b) => a.localeCompare(b));

  const rows = dates
    .filter((date) => isInDateRange(date, dateFrom, dateTo))
    .map((date) => {
      const entry = daily[date];
      if (!entry) return null;

      const stats =
        source
          ? entry.bySource[source]
          : model
            ? entry.byModel[model]
            : entry.totals;
      if (!stats) return null;

      return {
        date,
        source: source ?? "all",
        model: model ?? "all",
        sessionCount: stats.sessions,
        messageCount: stats.messages,
        toolCallCount: stats.toolCalls,
        tokens: toTokenUsage(stats),
        costUsd: stats.costUsd,
        totalDurationMs: stats.durationMs,
      } satisfies DailyAggregate;
    })
    .filter((row): row is DailyAggregate => row !== null);

  return rows;
};

export const getDashboardSummaryFromStore = async (
  dateFrom?: string,
  dateTo?: string,
): Promise<DashboardSummary> => {
  const daily = await readDailyStore();
  const byAgent = createEmptyByAgent();
  const byModelMap = new Map<string, DayStats>();
  const byRepoMap = new Map<string, DayStats>();
  const byHourMap = new Map<number, DayStats>();
  const byHourSourceMap = new Map<number, Map<string, DayStats>>();
  const totals = createEmptyDayStats();
  let activeMinutes = 0;
  const prompts = emptyPromptStats();

  for (const date of Object.keys(daily)) {
    if (!isInDateRange(date, dateFrom, dateTo)) continue;

    const entry = daily[date];
    if (!entry) continue;

    addDayStats(totals, entry.totals);
    activeMinutes += countActiveMinutes(entry.active);
    if (entry.prompts) addPromptStats(prompts, entry.prompts);

    for (const source of SESSION_SOURCES) {
      const stats = entry.bySource[source];
      if (!stats) continue;

      const target = byAgent[source];
      target.sessions += stats.sessions;
      target.events += stats.messages + stats.toolCalls;
      target.tokens.inputTokens += stats.inputTokens;
      target.tokens.outputTokens += stats.outputTokens;
      target.tokens.cacheReadTokens += stats.cacheReadTokens;
      target.tokens.cacheWriteTokens += stats.cacheWriteTokens;
      target.tokens.reasoningTokens += stats.reasoningTokens;
      target.costUsd += stats.costUsd;
    }

    for (const [model, modelStats] of Object.entries(entry.byModel)) {
      if (!byModelMap.has(model)) {
        byModelMap.set(model, createEmptyDayStats());
      }

      addDayStats(byModelMap.get(model) as DayStats, modelStats);
    }

    for (const [repo, repoStats] of Object.entries(entry.byRepo)) {
      if (!byRepoMap.has(repo)) {
        byRepoMap.set(repo, createEmptyDayStats());
      }

      addDayStats(byRepoMap.get(repo) as DayStats, repoStats);
    }

    for (const [hour, hourStats] of Object.entries(entry.byHour)) {
      const hourNum = Number(hour);
      if (!byHourMap.has(hourNum)) {
        byHourMap.set(hourNum, createEmptyDayStats());
      }

      addDayStats(byHourMap.get(hourNum) as DayStats, hourStats);
    }

    for (const [hour, sources] of Object.entries(entry.byHourSource)) {
      const hourNum = Number(hour);
      if (!byHourSourceMap.has(hourNum)) {
        byHourSourceMap.set(hourNum, new Map());
      }
      const sourceMap = byHourSourceMap.get(hourNum) as Map<string, DayStats>;
      for (const [source, sourceStats] of Object.entries(sources)) {
        if (!sourceMap.has(source)) {
          sourceMap.set(source, createEmptyDayStats());
        }
        addDayStats(sourceMap.get(source) as DayStats, sourceStats);
      }
    }
  }

  const byModel = [...byModelMap.entries()]
    .map(([model, stats]) => ({
      model,
      sessions: stats.sessions,
      tokens: toTokenUsage(stats),
      costUsd: stats.costUsd,
    }))
    .sort((left, right) => {
      if (right.sessions !== left.sessions) return right.sessions - left.sessions;
      return right.costUsd - left.costUsd;
    })
    .slice(0, 100);

  const dailyTimeline =
    dateFrom && dateTo ? await getDailyTimelineFromStore(dateFrom, dateTo) : [];
  const topRepos = buildTopRepos(byRepoMap);

  const hourlyBreakdown: HourlyBreakdownEntry[] = Array.from({ length: 24 }, (_, hour) => {
    const stats = byHourMap.get(hour) ?? createEmptyDayStats();
    const sourceMap = byHourSourceMap.get(hour);
    const byAgent = sourceMap
      ? SESSION_SOURCES
          .filter((source) => sourceMap.has(source))
          .map((source) => {
            const s = sourceMap.get(source) as DayStats;
            return {
              source,
              sessions: s.sessions,
              tokens: toTokenUsage(s),
              costUsd: s.costUsd,
            };
          })
          .sort((a, b) => {
            const aTot = a.tokens.inputTokens + a.tokens.outputTokens;
            const bTot = b.tokens.inputTokens + b.tokens.outputTokens;
            return bTot - aTot;
          })
      : [];
    return {
      hour,
      sessions: stats.sessions,
      tokens: toTokenUsage(stats),
      costUsd: stats.costUsd,
      durationMs: stats.durationMs,
      byAgent,
    };
  });

  return {
    totals: {
      sessions: totals.sessions,
      events: totals.messages + totals.toolCalls,
      messages: totals.messages,
      toolCalls: totals.toolCalls,
      tokens: toTokenUsage(totals),
      costUsd: totals.costUsd,
      durationMs: totals.durationMs,
      activeTimeMs: activeMinutes * 60_000,
      prompts,
    },
    byAgent,
    byModel,
    dailyTimeline,
    topRepos,
    topTools: [],
    hourlyBreakdown,
  };
};
