import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SessionSource } from "../shared/schema";
import type { AppSettings } from "../shared/types";
import type { Session } from "./session-schema";

export interface ScanStateEntry {
  source: SessionSource;
  fileSize: number;
  mtimeMs: number;
  parsedAt: string;
}

export type ScanStateStore = Record<string, ScanStateEntry>;

export interface DayStats {
  sessions: number;
  messages: number;
  toolCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  costUsd: number;
  durationMs: number;
}

export interface DailyAggregateEntry {
  bySource: Record<string, DayStats>;
  byModel: Record<string, DayStats>;
  byRepo: Record<string, DayStats>;
  byHour: Record<string, DayStats>;
  byHourSource: Record<string, Record<string, DayStats>>;
  totals: DayStats;
  /** Minutes with any session running (base64 1440-bit map; see activeMinutes.ts). */
  active?: string;
  /** Prompts the user typed that day: count, words, longest (numbers only). */
  prompts?: { count: number; words: number; longest: number };
}

export type DailyStore = Record<string, DailyAggregateEntry>;

export interface AggregationMeta {
  version: number;
  timeZone: string;
}

const DATA_DIR = join(homedir(), ".ai-wrapped");
const SCAN_STATE_PATH = join(DATA_DIR, "scan-state.json");
const DAILY_PATH = join(DATA_DIR, "daily.json");
const AGGREGATION_META_PATH = join(DATA_DIR, "aggregation-meta.json");
const SETTINGS_PATH = join(DATA_DIR, "settings.json");
const SESSIONS_PATH = join(DATA_DIR, "sessions.json");
const AGGREGATION_META_VERSION = 3;

const DEFAULT_SETTINGS: AppSettings = {
  scanOnLaunch: true,
  scanIntervalMinutes: 5,
  theme: "system",
  customPaths: {},
};

let scanStateCache: ScanStateStore | null = null;
let dailyCache: DailyStore | null = null;
let settingsCache: AppSettings | null = null;

const clone = <T>(value: T): T => structuredClone(value);

const ensureDataDir = () => {
  mkdirSync(DATA_DIR, { recursive: true });
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const toNumber = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const toStringOr = (value: unknown, fallback: string): string =>
  typeof value === "string" && value.length > 0 ? value : fallback;

const readJson = async <T>(path: string, fallback: T): Promise<T> => {
  try {
    const text = await Bun.file(path).text();
    const parsed = JSON.parse(text) as unknown;
    return parsed as T;
  } catch {
    return fallback;
  }
};

const writeJson = async <T>(path: string, value: T): Promise<void> => {
  ensureDataDir();
  await Bun.write(path, `${JSON.stringify(value, null, 2)}\n`);
};

export const createEmptyDayStats = (): DayStats => ({
  sessions: 0,
  messages: 0,
  toolCalls: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  reasoningTokens: 0,
  costUsd: 0,
  durationMs: 0,
});

const normalizeDayStats = (value: unknown): DayStats => {
  if (!isRecord(value)) {
    return createEmptyDayStats();
  }

  return {
    sessions: toNumber(value.sessions),
    messages: toNumber(value.messages),
    toolCalls: toNumber(value.toolCalls),
    inputTokens: toNumber(value.inputTokens),
    outputTokens: toNumber(value.outputTokens),
    cacheReadTokens: toNumber(value.cacheReadTokens),
    cacheWriteTokens: toNumber(value.cacheWriteTokens),
    reasoningTokens: toNumber(value.reasoningTokens),
    costUsd: toNumber(value.costUsd),
    durationMs: toNumber(value.durationMs),
  };
};

const normalizeDailyStore = (value: unknown): DailyStore => {
  if (!isRecord(value)) {
    return {};
  }

  const output: DailyStore = {};

  for (const [date, rawEntry] of Object.entries(value)) {
    if (!isRecord(rawEntry)) {
      continue;
    }

    const bySource: Record<string, DayStats> = {};
    if (isRecord(rawEntry.bySource)) {
      for (const [source, rawStats] of Object.entries(rawEntry.bySource)) {
        bySource[source] = normalizeDayStats(rawStats);
      }
    }

    const byModel: Record<string, DayStats> = {};
    if (isRecord(rawEntry.byModel)) {
      for (const [model, rawStats] of Object.entries(rawEntry.byModel)) {
        byModel[model] = normalizeDayStats(rawStats);
      }
    }

    const byRepo: Record<string, DayStats> = {};
    if (isRecord(rawEntry.byRepo)) {
      for (const [repo, rawStats] of Object.entries(rawEntry.byRepo)) {
        byRepo[repo] = normalizeDayStats(rawStats);
      }
    }

    const byHour: Record<string, DayStats> = {};
    if (isRecord(rawEntry.byHour)) {
      for (const [hour, rawStats] of Object.entries(rawEntry.byHour)) {
        byHour[hour] = normalizeDayStats(rawStats);
      }
    }

    const byHourSource: Record<string, Record<string, DayStats>> = {};
    if (isRecord(rawEntry.byHourSource)) {
      for (const [hour, rawSources] of Object.entries(rawEntry.byHourSource)) {
        if (!isRecord(rawSources)) continue;
        byHourSource[hour] = {};
        for (const [source, rawStats] of Object.entries(rawSources)) {
          byHourSource[hour][source] = normalizeDayStats(rawStats);
        }
      }
    }

    output[date] = {
      bySource,
      byModel,
      byRepo,
      byHour,
      byHourSource,
      totals: normalizeDayStats(rawEntry.totals),
      ...(typeof rawEntry.active === "string" ? { active: rawEntry.active } : {}),
      ...(isRecord(rawEntry.prompts)
        ? {
            prompts: {
              count: toNumber(rawEntry.prompts.count),
              words: toNumber(rawEntry.prompts.words),
              longest: toNumber(rawEntry.prompts.longest),
            },
          }
        : {}),
    };
  }

  return output;
};

const normalizeAggregationMeta = (value: unknown): AggregationMeta | null => {
  if (!isRecord(value)) {
    return null;
  }

  const version = value.version;
  const timeZone = value.timeZone;
  if (
    typeof version !== "number" ||
    !Number.isFinite(version) ||
    !Number.isInteger(version) ||
    typeof timeZone !== "string" ||
    timeZone.trim().length === 0
  ) {
    return null;
  }

  return {
    version,
    timeZone: timeZone.trim(),
  };
};

const normalizeScanState = (value: unknown): ScanStateStore => {
  if (!isRecord(value)) {
    return {};
  }

  const output: ScanStateStore = {};

  for (const [filePath, rawState] of Object.entries(value)) {
    if (!isRecord(rawState)) {
      continue;
    }

    const source = rawState.source;
    if (typeof source !== "string") {
      continue;
    }

    output[filePath] = {
      source: source as SessionSource,
      fileSize: toNumber(rawState.fileSize),
      mtimeMs: toNumber(rawState.mtimeMs),
      parsedAt: toStringOr(rawState.parsedAt, new Date(0).toISOString()),
    };
  }

  return output;
};

const normalizeSettings = (value: unknown): AppSettings => {
  if (!isRecord(value)) {
    return clone(DEFAULT_SETTINGS);
  }

  const customPathsInput = isRecord(value.customPaths) ? value.customPaths : {};
  const customPaths: AppSettings["customPaths"] = {};

  for (const [source, pathValue] of Object.entries(customPathsInput)) {
    if (typeof pathValue === "string") {
      customPaths[source as SessionSource] = pathValue;
    }
  }

  return {
    scanOnLaunch:
      typeof value.scanOnLaunch === "boolean" ? value.scanOnLaunch : DEFAULT_SETTINGS.scanOnLaunch,
    scanIntervalMinutes:
      typeof value.scanIntervalMinutes === "number" && Number.isFinite(value.scanIntervalMinutes)
        ? Math.max(1, Math.floor(value.scanIntervalMinutes))
        : DEFAULT_SETTINGS.scanIntervalMinutes,
    theme:
      value.theme === "system" || value.theme === "light" || value.theme === "dark"
        ? value.theme
        : DEFAULT_SETTINGS.theme,
    customPaths,
  };
};

export const readScanState = async (): Promise<ScanStateStore> => {
  if (scanStateCache === null) {
    const raw = await readJson<unknown>(SCAN_STATE_PATH, {});
    scanStateCache = normalizeScanState(raw);
  }

  return clone(scanStateCache);
};

export const writeScanState = async (state: ScanStateStore): Promise<void> => {
  scanStateCache = normalizeScanState(state);
  await writeJson(SCAN_STATE_PATH, scanStateCache);
};

export const readDailyStore = async (): Promise<DailyStore> => {
  if (dailyCache === null) {
    const raw = await readJson<unknown>(DAILY_PATH, {});
    dailyCache = normalizeDailyStore(raw);
  }

  return clone(dailyCache);
};

export const writeDailyStore = async (daily: DailyStore): Promise<void> => {
  dailyCache = normalizeDailyStore(daily);
  await writeJson(DAILY_PATH, dailyCache);
};

const rawDailyStoreHasSessions = (raw: unknown): boolean => {
  if (!isRecord(raw)) {
    return false;
  }

  for (const rawEntry of Object.values(raw)) {
    if (!isRecord(rawEntry)) {
      continue;
    }

    const totals = isRecord(rawEntry.totals) ? rawEntry.totals : null;
    const hasSessions = totals && typeof totals.sessions === "number" && totals.sessions > 0;
    if (hasSessions) {
      return true;
    }
  }

  return false;
};

export const dailyStoreMissingRepoDimension = async (): Promise<boolean> => {
  const raw = await readJson<unknown>(DAILY_PATH, {});
  if (!isRecord(raw)) {
    return false;
  }

  for (const rawEntry of Object.values(raw)) {
    if (!isRecord(rawEntry)) {
      continue;
    }

    if (!Object.prototype.hasOwnProperty.call(rawEntry, "byRepo")) {
      return true;
    }
  }

  return false;
};

export const rawDailyStoreMissingHourDimension = (raw: unknown): boolean => {
  if (!isRecord(raw)) {
    return false;
  }

  for (const rawEntry of Object.values(raw)) {
    if (!isRecord(rawEntry)) {
      continue;
    }

    const totals = isRecord(rawEntry.totals) ? rawEntry.totals : null;
    const hasSessions = totals && typeof totals.sessions === "number" && totals.sessions > 0;
    if (!hasSessions) {
      continue;
    }

    if (!Object.prototype.hasOwnProperty.call(rawEntry, "byHour")) {
      return true;
    }

    const byHour = rawEntry.byHour;
    if (!isRecord(byHour)) {
      return true;
    }

    if (!Object.prototype.hasOwnProperty.call(rawEntry, "byHourSource")) {
      return true;
    }

    const byHourSource = rawEntry.byHourSource;
    if (!isRecord(byHourSource)) {
      return true;
    }
  }

  return false;
};

export const rawAggregationMetaNeedsTimeZoneBackfill = (
  rawMeta: unknown,
  currentTimeZone: string,
): boolean => {
  const normalizedCurrent =
    typeof currentTimeZone === "string" && currentTimeZone.trim().length > 0
      ? currentTimeZone.trim()
      : "UTC";
  const meta = normalizeAggregationMeta(rawMeta);
  if (!meta) {
    return true;
  }

  if (meta.version !== AGGREGATION_META_VERSION) {
    return true;
  }

  return meta.timeZone !== normalizedCurrent;
};

/** True when days were stored before busy minutes or prompt counts were tracked. */
export const dailyStoreMissingActiveDimension = async (): Promise<boolean> => {
  const raw = await readJson<unknown>(DAILY_PATH, {});
  if (!isRecord(raw)) return false;
  return Object.values(raw).some((entry) => {
    if (!isRecord(entry) || !isRecord(entry.totals)) return false;
    const duration = entry.totals.durationMs;
    const sessions = entry.totals.sessions;
    const missingActive = typeof duration === "number" && duration > 0 && typeof entry.active !== "string";
    const missingPrompts = typeof sessions === "number" && sessions > 0 && !isRecord(entry.prompts);
    return missingActive || missingPrompts;
  });
};

export const dailyStoreMissingHourDimension = async (): Promise<boolean> => {
  const raw = await readJson<unknown>(DAILY_PATH, {});
  return rawDailyStoreMissingHourDimension(raw);
};

export const dailyStoreNeedsTimeZoneBackfill = async (
  currentTimeZone: string,
): Promise<boolean> => {
  const rawDaily = await readJson<unknown>(DAILY_PATH, {});
  if (!rawDailyStoreHasSessions(rawDaily)) {
    return false;
  }

  const rawMeta = await readJson<unknown>(AGGREGATION_META_PATH, null);
  return rawAggregationMetaNeedsTimeZoneBackfill(rawMeta, currentTimeZone);
};

export const writeAggregationMeta = async (timeZone: string): Promise<void> => {
  const normalizedTimeZone =
    typeof timeZone === "string" && timeZone.trim().length > 0 ? timeZone.trim() : "UTC";
  await writeJson<AggregationMeta>(AGGREGATION_META_PATH, {
    version: AGGREGATION_META_VERSION,
    timeZone: normalizedTimeZone,
  });
};

/**
 * Parsed sessions per log file, so a scan re-reads only changed files and
 * still rebuilds the daily totals from every session. Files that are gone
 * (agents delete old logs) keep their sessions here. Bump the version when
 * parsing changes what a session counts; the next scan re-reads everything.
 */
export const SESSION_CACHE_VERSION = 1;

export interface SessionCacheEntry {
  sessions: Session[];
  /** Claude message ids with usage in this file, and those another file counts. */
  ids?: string[];
  skipped?: string[];
}

export interface SessionCache {
  version: number;
  files: Record<string, SessionCacheEntry>;
}

export const readSessionCache = async (): Promise<SessionCache | null> => {
  const raw = await readJson<unknown>(SESSIONS_PATH, null);
  if (!isRecord(raw) || raw.version !== SESSION_CACHE_VERSION || !isRecord(raw.files)) return null;
  return { version: SESSION_CACHE_VERSION, files: raw.files as Record<string, SessionCacheEntry> };
};

export const writeSessionCache = async (files: Record<string, SessionCacheEntry>): Promise<void> => {
  ensureDataDir();
  await Bun.write(SESSIONS_PATH, JSON.stringify({ version: SESSION_CACHE_VERSION, files }));
};

export const getSettings = async (): Promise<AppSettings> => {
  if (settingsCache === null) {
    const raw = await readJson<unknown>(SETTINGS_PATH, DEFAULT_SETTINGS);
    settingsCache = normalizeSettings(raw);
  }

  return clone(settingsCache);
};

export const setSettings = async (settings: AppSettings): Promise<void> => {
  settingsCache = normalizeSettings(settings);
  await writeJson(SETTINGS_PATH, settingsCache);
};

export const paths = {
  dataDir: DATA_DIR,
  scanState: SCAN_STATE_PATH,
  daily: DAILY_PATH,
  aggregationMeta: AGGREGATION_META_PATH,
  settings: SETTINGS_PATH,
};
