import type { SessionSource } from "../shared/schema";
import { aggregateSessionsByDate, resolveAggregationTimeZone } from "./aggregator";
import { discoverAll } from "./discovery";
import { normalizeSession } from "./normalizer";
import { parseFile } from "./parsers";
import type { RawParsedSession } from "./parsers/types";
import {
  dailyStoreNeedsTimeZoneBackfill,
  readScanState,
  readSessionCache,
  type SessionCacheEntry,
  writeAggregationMeta,
  writeDailyStore,
  writeScanState,
  writeSessionCache,
} from "./store";
import { prefetchPricing } from "./pricing";
import { fileKey, findT3Cache, readT3History, T3_KEY_PREFIX } from "./t3History";

export interface ScanOptions {
  fullScan?: boolean;
  sources?: SessionSource[];
  timeZone?: string;
}

export interface ScanResult {
  scanned: number;
  total: number;
  errors: number;
}

type CacheEntry = SessionCacheEntry;
const T3_STATE_KEY = "t3:usage-cache";
type Candidate = Awaited<ReturnType<typeof discoverAll>>[number];

/** Message ids that carry usage in a parsed Claude file. */
const usageIds = (parsed: RawParsedSession[]): string[] => {
  const ids = new Set<string>();
  for (const session of parsed) {
    if (session.source !== "claude") continue;
    for (const event of session.events) if (event.tokens && event.messageId) ids.add(event.messageId);
  }
  return [...ids].sort();
};

/**
 * Forked and resumed Claude Code sessions copy earlier messages, usage
 * included, into a new file. Each message id counts once, in the first file
 * (by path) that has it; the copies carry the same timestamps, so daily
 * totals come out the same whichever file counts it.
 */
const ownerIndex = (entries: Record<string, CacheEntry>) => {
  const owner = new Map<string, string>();
  for (const [path, entry] of Object.entries(entries)) {
    for (const id of entry.ids ?? []) {
      const current = owner.get(id);
      if (current === undefined || path < current) owner.set(id, path);
    }
  }
  return owner;
};

const skippedFor = (path: string, ids: string[], owner: Map<string, string>) =>
  ids.filter((id) => (owner.get(id) ?? path) !== path);

const parseEntry = async (candidate: Candidate, skip: (ids: string[]) => string[]): Promise<CacheEntry | null> => {
  const parsed = await parseFile(candidate);
  if (parsed.length === 0) return null;
  const ids = usageIds(parsed);
  const skipped = skip(ids);
  if (skipped.length > 0) {
    const drop = new Set(skipped);
    for (const session of parsed) {
      for (const event of session.events) {
        if (event.messageId && drop.has(event.messageId)) {
          event.tokens = null;
          event.costUsd = null;
        }
      }
    }
  }
  return {
    // Titles are prompt text; the cache keeps numbers only.
    sessions: parsed.map((session) => ({ ...normalizeSession(session).session, title: null })),
    ...(ids.length > 0 ? { ids, skipped } : {}),
  };
};

export const runScan = async (options: ScanOptions = {}): Promise<ScanResult> => {
  await prefetchPricing();
  const aggregationTimeZone = resolveAggregationTimeZone(options.timeZone);
  const cache = await readSessionCache();
  const shouldFullScan =
    !cache || Boolean(options.fullScan) || (await dailyStoreNeedsTimeZoneBackfill(aggregationTimeZone));
  const candidates = await discoverAll(options.sources);
  const scanState = await readScanState();
  // Sessions from files that no longer exist stay: agents delete old logs.
  const entries: Record<string, CacheEntry> = cache?.files ?? {};

  const changed = shouldFullScan
    ? candidates
    : candidates.filter((candidate) => {
        const state = scanState[candidate.path];
        return !state || state.mtimeMs !== candidate.mtime || state.fileSize !== candidate.size || !entries[candidate.path];
      });

  let scanned = 0;
  let errors = 0;
  // First guess at which copy counts, from what the last scan saw.
  const previousOwner = ownerIndex(entries);

  for (const candidate of changed) {
    const entry = await parseEntry(candidate, (ids) => skippedFor(candidate.path, ids, previousOwner));
    scanState[candidate.path] = {
      source: candidate.source,
      fileSize: candidate.size,
      mtimeMs: candidate.mtime,
      parsedAt: new Date().toISOString(),
    };
    if (!entry) {
      errors += 1;
      entries[candidate.path] = { sessions: [] };
      continue;
    }
    entries[candidate.path] = entry;
    scanned += 1;
  }

  // Re-read files whose copied messages now belong to another file (or back).
  let reassigned = 0;
  if (changed.length > 0) {
    const owner = ownerIndex(entries);
    const byPath = new Map(candidates.map((candidate) => [candidate.path, candidate]));
    for (const [path, entry] of Object.entries(entries)) {
      if (!entry.ids) continue;
      const expected = skippedFor(path, entry.ids, owner);
      if (expected.join("\n") === (entry.skipped ?? []).join("\n")) continue;
      const candidate = byPath.get(path);
      if (!candidate) continue;
      const next = await parseEntry(candidate, () => expected);
      if (next) {
        entries[path] = next;
        reassigned += 1;
      }
    }
  }

  // A file that moved (Codex archives old rollouts) is the same file: keep
  // the copy we can still read.
  const liveKeys = new Set(candidates.map((candidate) => fileKey(candidate.source, candidate.path)));
  const livePaths = new Set(candidates.map((candidate) => candidate.path));
  let moved = 0;
  for (const [path, entry] of Object.entries(entries)) {
    if (path.startsWith(T3_KEY_PREFIX) || livePaths.has(path)) continue;
    const source = entry.sessions[0]?.source;
    if (source && liveKeys.has(fileKey(source, path))) {
      delete entries[path];
      moved += 1;
    }
  }

  // Older history from T3 Code's usage cache, for logs that are gone.
  const t3 = await findT3Cache();
  const t3State = scanState[T3_STATE_KEY];
  const t3Changed = t3
    ? !t3State || t3State.mtimeMs !== t3.mtimeMs || t3State.fileSize !== t3.size
    : Object.keys(entries).some((path) => path.startsWith(T3_KEY_PREFIX));
  const rebuild = shouldFullScan || changed.length > 0 || reassigned > 0 || moved > 0 || t3Changed;
  if (rebuild) {
    for (const path of Object.keys(entries)) if (path.startsWith(T3_KEY_PREFIX)) delete entries[path];
    if (t3) Object.assign(entries, await readT3History(t3, entries, livePaths));
    if (t3) {
      scanState[T3_STATE_KEY] = { source: "claude", fileSize: t3.size, mtimeMs: t3.mtimeMs, parsedAt: new Date().toISOString() };
    } else delete scanState[T3_STATE_KEY];
  }

  await writeScanState(scanState);

  if (rebuild) {
    await writeSessionCache(entries);
    await writeDailyStore(
      aggregateSessionsByDate(
        Object.values(entries).flatMap((entry) => entry.sessions),
        { timeZone: aggregationTimeZone },
      ),
    );
    await writeAggregationMeta(aggregationTimeZone);
  }

  return {
    scanned,
    total: candidates.length,
    errors,
  };
};
