// Older history from T3 Code's usage cache.
//
// T3 Code (https://t3.codes) keeps per-request usage for every Claude Code and
// Codex log it has seen, in ~/.t3/userdata/usage-scan-cache-v<N>.json, and it
// keeps them after the agent deletes the log (Claude Code drops sessions
// older than 30 days by default). For logs that are gone, those rows are the
// only record left, so they're added here as sessions: tokens, models and
// times only (no prompts, tool calls or text; T3 doesn't keep those).
//
// Overlaps: a log we can still read, or one we read before it was deleted,
// always wins; Claude messages are matched by message id, so a message counts
// once even when T3 saw it in a fork or in a file we still have.
//
// The format is T3's own and undocumented; anything that doesn't look as
// expected is skipped.

import { readdir, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { SessionSource } from "../shared/schema";
import { expandHome } from "./discovery/utils";
import { normalizeSession } from "./normalizer";
import type { SessionEvent } from "./session-schema";
import type { SessionCacheEntry } from "./store";

/** Where T3 keeps its data (T3_HOME overrides ~/.t3). */
const t3UserData = () => join(Bun.env.T3_HOME?.trim() || expandHome("~/.t3"), "userdata");

/** Agents whose rows were checked against our own parsers. */
const SOURCES: Partial<Record<string, SessionSource>> = { claude: "claude", codex: "codex" };

export const T3_KEY_PREFIX = "t3:";

export interface T3CacheFile {
  path: string;
  mtimeMs: number;
  size: number;
}

/** The newest T3 usage cache, if T3 is installed. */
export const findT3Cache = async (): Promise<T3CacheFile | null> => {
  const dir = t3UserData();
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return null;
  }
  const best = names
    .map((name) => ({ name, version: Number(/^usage-scan-cache-v(\d+)\.json$/.exec(name)?.[1] ?? Number.NaN) }))
    .filter((entry) => Number.isFinite(entry.version))
    .sort((a, b) => b.version - a.version)[0];
  if (!best) return null;
  const path = join(dir, best.name);
  try {
    const info = await stat(path);
    return { path, mtimeMs: info.mtimeMs, size: info.size };
  } catch {
    return null;
  }
};

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);

/** Same file wherever it lives (Codex moves rollouts into archived_sessions). */
export const fileKey = (source: string, path: string) => `${source}:${basename(path)}`;

const sessionIdFor = (source: SessionSource, path: string) => {
  if (source === "claude" && path.includes("/subagents/")) return basename(dirname(dirname(path)));
  const name = basename(path).replace(/\.jsonl$/, "");
  const uuid = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(name)?.[1];
  return uuid ?? name;
};

/** Claude Code project folder of a log ("-home-me-app"), used to find its working directory. */
const claudeProject = (path: string) => {
  const parts = path.split(/[\\/]/);
  const at = parts.lastIndexOf("projects");
  return at >= 0 ? parts[at + 1] ?? null : null;
};

/**
 * Sessions for logs T3 remembers but we can't read anymore, keyed
 * "t3:<original path>". `entries` are our own parsed files (live or cached).
 */
export const readT3History = async (
  cache: T3CacheFile,
  entries: Record<string, SessionCacheEntry>,
  livePaths: Set<string>,
): Promise<Record<string, SessionCacheEntry>> => {
  let data: { files?: unknown; models?: unknown };
  try {
    data = (await Bun.file(cache.path).json()) as typeof data;
  } catch {
    return {};
  }
  const files = data.files && typeof data.files === "object" ? (data.files as Record<string, unknown>) : null;
  const models = Array.isArray(data.models) ? data.models : null;
  if (!files || !models) return {};

  // What we already have: files (by name, so moved ones match), Claude
  // message ids, and the working directory of each Claude project folder.
  const known = new Set<string>();
  const claimed = new Set<string>();
  const projectCwd = new Map<string, string>();
  for (const [path, entry] of Object.entries(entries)) {
    if (path.startsWith(T3_KEY_PREFIX)) continue;
    const source = entry.sessions[0]?.source;
    if (source) known.add(fileKey(source, path));
    for (const id of entry.ids ?? []) claimed.add(id);
    for (const session of entry.sessions) {
      const project = session.source === "claude" ? claudeProject(session.filePath) : null;
      if (project && session.cwd && !projectCwd.has(project)) projectCwd.set(project, session.cwd);
    }
  }

  const out: Record<string, SessionCacheEntry> = {};
  const seen = new Set<string>();
  for (const [path, raw] of Object.entries(files)) {
    const file = raw && typeof raw === "object" ? (raw as { p?: unknown; r?: unknown }) : null;
    const source = typeof file?.p === "string" ? SOURCES[file.p] : undefined;
    if (!file || !source || !Array.isArray(file.r) || file.r.length === 0) continue;
    if (livePaths.has(path) || entries[path] || known.has(fileKey(source, path))) continue;

    const sessionId = sessionIdFor(source, path);
    const events: SessionEvent[] = [];
    file.r.forEach((row: unknown, index: number) => {
      if (!Array.isArray(row) || row.length < 9) return;
      const at = num(row[0]);
      const model = typeof row[1] === "number" ? models[row[1]] : null;
      if (!at || typeof model !== "string") return;
      const id = typeof row[8] === "string" ? row[8] : null;
      if (id) {
        // Claude ids are "msg_…:req_…"; match ours on the message id.
        const messageId = source === "claude" ? id.split(":")[0] ?? id : id;
        if (claimed.has(messageId) || seen.has(id)) return;
        seen.add(id);
      }
      const reasoning = num(row[7]);
      events.push({
        id: `${sessionId}:t3:${index}`,
        sessionId,
        kind: "assistant",
        timestamp: new Date(at).toISOString(),
        role: "assistant",
        text: null,
        toolName: null,
        toolInput: null,
        toolOutput: null,
        model,
        parentId: null,
        messageId: null,
        isDelta: false,
        // Output includes reasoning in T3's rows; ours keeps them apart.
        tokens: {
          inputTokens: num(row[3]),
          cacheReadTokens: num(row[4]),
          cacheWriteTokens: num(row[5]),
          outputTokens: Math.max(0, num(row[6]) - reasoning),
          reasoningTokens: reasoning,
        },
        costUsd: null,
      });
    });
    if (events.length === 0) continue;

    const project = source === "claude" ? claudeProject(path) : null;
    const { session } = normalizeSession({
      sessionId,
      source,
      filePath: path,
      fileSizeBytes: 0,
      metadata: { cwd: (project && projectCwd.get(project)) ?? null, gitBranch: null, model: null, cliVersion: null, title: null },
      events,
    });
    out[`${T3_KEY_PREFIX}${path}`] = { sessions: [{ ...session, title: null }] };
  }
  return out;
};
