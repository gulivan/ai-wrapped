export type SessionSource =
  | "claude"
  | "codex"
  | "gemini"
  | "opencode"
  | "droid"
  | "copilot"
  | "amp"
  | "codebuff"
  | "goose"
  | "hermes"
  | "kilo"
  | "kimi"
  | "openclaw"
  | "pi"
  | "qwen"
  | "agy"
  | "deepseek"
  | "grok"
  | "cursor"
  | "zcode";

export const SESSION_SOURCES: SessionSource[] = [
  "claude",
  "codex",
  "gemini",
  "opencode",
  "droid",
  "copilot",
  "amp",
  "codebuff",
  "goose",
  "hermes",
  "kilo",
  "kimi",
  "openclaw",
  "pi",
  "qwen",
  "agy",
  "deepseek",
  "grok",
  "cursor",
  "zcode",
];

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
}

export type {
  Session,
  SessionEvent,
  SessionEventKind,
  SessionFilters,
  SessionModelUsage,
  SessionSortBy,
  SessionSortDir,
} from "./session-types";

export const EMPTY_TOKEN_USAGE: TokenUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  reasoningTokens: 0,
};

export interface DailyAggregate {
  date: string;
  source: SessionSource | "all";
  model: string | "all";
  sessionCount: number;
  messageCount: number;
  toolCallCount: number;
  tokens: TokenUsage;
  costUsd: number;
  totalDurationMs: number;
}

export interface HourlyAgentEntry {
  source: SessionSource;
  sessions: number;
  tokens: TokenUsage;
  costUsd: number;
}

export interface HourlyBreakdownEntry {
  hour: number;
  sessions: number;
  tokens: TokenUsage;
  costUsd: number;
  durationMs: number;
  byAgent: HourlyAgentEntry[];
}

export interface DashboardSummary {
  totals: {
    sessions: number;
    events: number;
    messages: number;
    toolCalls: number;
    tokens: TokenUsage;
    costUsd: number;
    durationMs: number;
    /** Wall-clock time with any session running (parallel sessions counted once). */
    activeTimeMs?: number;
    /** Prompts the user typed: count, words, longest (numbers only). */
    prompts?: { count: number; words: number; longest: number };
  };
  byAgent: Record<
    SessionSource,
    {
      sessions: number;
      events: number;
      tokens: TokenUsage;
      costUsd: number;
    }
  >;
  byModel: Array<{
    model: string;
    sessions: number;
    tokens: TokenUsage;
    costUsd: number;
  }>;
  dailyTimeline: DailyAggregate[];
  topRepos: Array<{ repo: string; sessions: number; tokens: number; costUsd: number; durationMs: number }>;
  topTools: Array<{ tool: string; count: number }>;
  hourlyBreakdown: HourlyBreakdownEntry[];
}

export interface TrayStats {
  todayTokens: number;
  todayCost: number;
  todaySessions: number;
  todayEvents: number;
  activeSessions: number;
}
