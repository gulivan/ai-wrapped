import { Database } from "bun:sqlite";
import { readFile } from "node:fs/promises";
import { basename, dirname } from "node:path";
import type { SessionSource, TokenUsage } from "../../shared/schema";
import type { FileCandidate } from "../discovery";
import { extractText, normalizeTimestamp } from "../normalizer";
import type { SessionEvent } from "../session-schema";
import type { RawParsedSession } from "./types";
import { promptWordCount } from "../promptWords";

/** Joined text parts of a message content array (or a plain string). */
const contentText = (content: unknown): string =>
  typeof content === "string"
    ? content
    : asArray(content)
        .map((part) => string(asRecord(part)?.text) ?? "")
        .join("\n");

type JsonRecord = Record<string, unknown>;

const asRecord = (value: unknown): JsonRecord | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const string = (...values: unknown[]): string | null => {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
};

const number = (...values: unknown[]): number => {
  for (const value of values) {
    const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
    if (Number.isFinite(parsed)) return Math.max(0, parsed);
  }
  return 0;
};

const nested = (value: unknown, ...keys: string[]): unknown => {
  let current: unknown = value;
  for (const key of keys) {
    const record = asRecord(current);
    if (!record) return undefined;
    current = record[key];
  }
  return current;
};

const toTokens = (value: Partial<TokenUsage>): TokenUsage => ({
  inputTokens: Math.max(0, value.inputTokens ?? 0),
  outputTokens: Math.max(0, value.outputTokens ?? 0),
  cacheReadTokens: Math.max(0, value.cacheReadTokens ?? 0),
  cacheWriteTokens: Math.max(0, value.cacheWriteTokens ?? 0),
  reasoningTokens: Math.max(0, value.reasoningTokens ?? 0),
});

const hasTokens = (tokens: TokenUsage): boolean =>
  tokens.inputTokens + tokens.outputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens + tokens.reasoningTokens > 0;

const parseJsonLines = (content: string): JsonRecord[] =>
  content
    .split(/\r?\n/)
    .map((line) => {
      try {
        return asRecord(JSON.parse(line) as unknown);
      } catch {
        return null;
      }
    })
    .filter((value): value is JsonRecord => value !== null);

const timestamp = (value: unknown, fallback: number): string =>
  normalizeTimestamp(value) ?? new Date(fallback).toISOString();

const event = (
  sessionId: string,
  index: number,
  options: {
    timestamp: unknown;
    fallbackTimestamp: number;
    model?: string | null;
    tokens: TokenUsage;
    costUsd?: number | null;
    text?: string | null;
    id?: string | null;
  },
): SessionEvent => ({
  id: options.id ?? `${sessionId}:usage:${index}`,
  sessionId,
  kind: "assistant",
  timestamp: timestamp(options.timestamp, options.fallbackTimestamp),
  role: "assistant",
  text: options.text ?? null,
  toolName: null,
  toolInput: null,
  toolOutput: null,
  model: options.model ?? null,
  parentId: null,
  messageId: options.id ?? null,
  isDelta: false,
  tokens: hasTokens(options.tokens) ? options.tokens : null,
  costUsd: options.costUsd !== null && options.costUsd !== undefined && Number.isFinite(options.costUsd)
    ? Math.max(0, options.costUsd)
    : null,
});

const rawSession = (
  candidate: FileCandidate,
  sessionId: string,
  events: SessionEvent[],
  model: string | null = null,
): RawParsedSession | null =>
  events.length === 0
    ? null
    : {
        sessionId,
        source: candidate.source,
        filePath: candidate.path,
        fileSizeBytes: candidate.size,
        metadata: { cwd: null, gitBranch: null, model, cliVersion: null, title: null },
        events,
      };

const oneOrNone = (session: RawParsedSession | null): RawParsedSession[] => (session ? [session] : []);

const fileSessionId = (candidate: FileCandidate): string => basename(candidate.path).replace(/\.[^.]+(?:\.[^.]+)?$/, "");

const ampTokens = (usage: JsonRecord): TokenUsage =>
  toTokens({
    inputTokens: number(usage.inputTokens, usage.input_tokens, usage.input),
    outputTokens: number(usage.outputTokens, usage.output_tokens, usage.output, usage.totalTokens, usage.total_tokens, usage.total),
    cacheReadTokens: number(usage.cacheReadInputTokens, usage.cache_read_input_tokens),
    cacheWriteTokens: number(usage.cacheCreationInputTokens, usage.cache_creation_input_tokens),
  });

export const parseAmp = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  const root = asRecord(JSON.parse(await readFile(candidate.path, "utf8")) as unknown);
  if (!root) return [];
  const sessionId = string(root.id) ?? fileSessionId(candidate);
  const messages = asArray(root.messages).map(asRecord).filter((value): value is JsonRecord => value !== null);
  const ledger = asRecord(root.usageLedger);
  const ledgerEvents = asArray(ledger?.events).map(asRecord).filter((value): value is JsonRecord => value !== null);
  const source = ledgerEvents.length > 0 ? ledgerEvents : messages.filter((message) => string(message.role) === "assistant");
  const events = source.flatMap((entry, index) => {
    const usage = asRecord(entry.tokens) ?? asRecord(entry.usage);
    if (!usage) return [];
    const tokens = ampTokens(usage);
    return hasTokens(tokens)
      ? [event(sessionId, index, {
          timestamp: entry.timestamp,
          fallbackTimestamp: candidate.mtime,
          model: string(entry.model, usage.model),
          tokens,
          id: string(entry.id),
        })]
      : [];
  });
  return oneOrNone(rawSession(candidate, sessionId, events));
};

const standardTokens = (usage: JsonRecord): TokenUsage => {
  const cache = asRecord(usage.cache);
  return toTokens({
    inputTokens: number(usage.inputTokens, usage.input_tokens, usage.promptTokens, usage.prompt_tokens, usage.input),
    outputTokens: number(usage.outputTokens, usage.output_tokens, usage.completionTokens, usage.completion_tokens, usage.output),
    cacheReadTokens: number(
      usage.cacheReadInputTokens,
      usage.cache_read_input_tokens,
      nested(usage, "promptTokensDetails", "cachedTokens"),
      nested(usage, "prompt_tokens_details", "cached_tokens"),
      cache?.read,
      usage.cacheRead,
    ),
    cacheWriteTokens: number(
      usage.cacheCreationInputTokens,
      usage.cache_creation_input_tokens,
      usage.cacheWrite,
      cache?.write,
    ),
    reasoningTokens: number(usage.reasoning, usage.reasoningTokens, usage.thoughtsTokenCount, usage.thoughts_token_count),
  });
};

export const parseCodebuff = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  const parsed = JSON.parse(await readFile(candidate.path, "utf8")) as unknown;
  if (!Array.isArray(parsed)) return [];
  const sessionId = dirname(candidate.path).split("/").slice(-3).join("/") || fileSessionId(candidate);
  const events = parsed.flatMap((value, index) => {
    const message = asRecord(value);
    if (!message || !["assistant", "agent", "ai"].includes(string(message.role, message.variant) ?? "")) return [];
    const metadata = asRecord(message.metadata);
    const codebuff = asRecord(metadata?.codebuff);
    const usage = asRecord(metadata?.usage) ?? asRecord(codebuff?.usage);
    if (!usage) return [];
    const tokens = standardTokens(usage);
    return hasTokens(tokens)
      ? [event(sessionId, index, {
          timestamp: message.timestamp,
          fallbackTimestamp: candidate.mtime,
          model: string(metadata?.model, codebuff?.model),
          tokens,
          costUsd: number(message.costUsd, message.cost_usd) || null,
          id: string(message.id),
        })]
      : [];
  });
  return oneOrNone(rawSession(candidate, sessionId, events));
};

const sqliteRows = (path: string, query: string): JsonRecord[] => {
  const db = new Database(path, { readonly: true });
  try {
    return db.query(query).all() as JsonRecord[];
  } finally {
    db.close();
  }
};

export const parseGoose = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  try {
    const rows = sqliteRows(candidate.path, `
      SELECT id, model_config_json, created_at,
        COALESCE(accumulated_input_tokens, input_tokens, 0) AS input_tokens,
        COALESCE(accumulated_output_tokens, output_tokens, 0) AS output_tokens,
        COALESCE(accumulated_total_tokens, total_tokens, 0) AS total_tokens
      FROM sessions WHERE model_config_json IS NOT NULL`);
    return rows.flatMap((row) => {
      const config = asRecord(JSON.parse(String(row.model_config_json)) as unknown);
      const model = string(config?.model_name);
      const inputTokens = number(row.input_tokens);
      const outputTokens = number(row.output_tokens);
      const tokens = toTokens({ inputTokens, outputTokens, reasoningTokens: Math.max(0, number(row.total_tokens) - inputTokens - outputTokens) });
      const sessionId = string(row.id);
      const parsed = sessionId && model && hasTokens(tokens)
        ? rawSession(candidate, sessionId, [event(sessionId, 0, { timestamp: row.created_at, fallbackTimestamp: candidate.mtime, model, tokens, id: sessionId })], model)
        : null;
      return parsed ? [parsed] : [];
    });
  } catch {
    return [];
  }
};

export const parseHermes = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  try {
    const rows = sqliteRows(candidate.path, `
      SELECT id, model, started_at, message_count, input_tokens, output_tokens,
        cache_read_tokens, cache_write_tokens, reasoning_tokens, estimated_cost_usd, actual_cost_usd
      FROM sessions WHERE model IS NOT NULL AND TRIM(model) != ''`);
    return rows.flatMap((row) => {
      const sessionId = string(row.id);
      const model = string(row.model);
      const tokens = toTokens({
        inputTokens: number(row.input_tokens), outputTokens: number(row.output_tokens),
        cacheReadTokens: number(row.cache_read_tokens), cacheWriteTokens: number(row.cache_write_tokens),
        reasoningTokens: number(row.reasoning_tokens),
      });
      const parsed = sessionId && model && (hasTokens(tokens) || number(row.actual_cost_usd, row.estimated_cost_usd) > 0)
        ? rawSession(candidate, sessionId, [event(sessionId, 0, {
            timestamp: row.started_at, fallbackTimestamp: candidate.mtime, model, tokens,
            costUsd: number(row.actual_cost_usd, row.estimated_cost_usd) || null, id: sessionId,
          })], model)
        : null;
      return parsed ? [parsed] : [];
    });
  } catch {
    return [];
  }
};

export const parseKilo = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  try {
    const rows = sqliteRows(candidate.path, "SELECT id, session_id, data FROM message");
    return rows.flatMap((row) => {
      const data = asRecord(JSON.parse(String(row.data)) as unknown);
      if (!data || string(data.role) !== "assistant") return [];
      const tokenData = asRecord(data.tokens);
      if (!tokenData) return [];
      const tokens = standardTokens(tokenData);
      const sessionId = string(data.sessionId, row.session_id);
      const model = string(data.modelID, data.model);
      const created = nested(data, "time", "created");
      const parsed = sessionId && model && hasTokens(tokens)
        ? rawSession(candidate, sessionId, [event(sessionId, 0, {
            timestamp: created, fallbackTimestamp: candidate.mtime, model, tokens,
            costUsd: number(data.cost) || null, id: string(data.id, row.id),
          })], model)
        : null;
      return parsed ? [parsed] : [];
    });
  } catch {
    return [];
  }
};

export const parseKimi = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  const sessionId = fileSessionId(candidate);
  const events = parseJsonLines(await readFile(candidate.path, "utf8")).flatMap((line, index) => {
    const usage = asRecord(line.usage) ?? asRecord(nested(line, "message", "payload", "token_usage"));
    const isTurn = string(line.type) === "usage.record" ? string(line.usage_scope) === "turn" : Boolean(usage);
    if (!usage || !isTurn) return [];
    const tokens = toTokens({
      inputTokens: number(usage.input_other), outputTokens: number(usage.output),
      cacheReadTokens: number(usage.input_cache_read), cacheWriteTokens: number(usage.input_cache_creation),
    });
    const model = (string(line.model, nested(line, "message", "payload", "model")) ?? "kimi-code")
      .replace(/^kimi-code\//, "");
    return hasTokens(tokens)
      ? [event(sessionId, index, { timestamp: line.time ?? line.timestamp, fallbackTimestamp: candidate.mtime, model, tokens })]
      : [];
  });
  return oneOrNone(rawSession(candidate, sessionId, events));
};

export const parseOpenclaw = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  const sessionId = fileSessionId(candidate);
  let model: string | null = null;
  const events = parseJsonLines(await readFile(candidate.path, "utf8")).flatMap((line, index) => {
    const type = string(line.type);
    if (type === "model_change" || (type === "custom" && string(line.customType) === "model-snapshot")) {
      model = string(nested(line, "data", "modelId"), nested(line, "data", "model"), line.modelId, line.model) ?? model;
      return [];
    }
    const message = asRecord(line.message);
    if (type !== "message" || string(message?.role) !== "assistant") return [];
    const usage = asRecord(message?.usage);
    if (!usage) return [];
    const tokens = standardTokens(usage);
    const messageModel = string(message?.modelId, message?.model, model);
    return hasTokens(tokens)
      ? [event(sessionId, index, {
          timestamp: message?.timestamp ?? line.timestamp, fallbackTimestamp: candidate.mtime, model: messageModel, tokens,
          costUsd: number(nested(usage, "cost", "total")) || null,
        })]
      : [];
  });
  return oneOrNone(rawSession(candidate, sessionId, events, model));
};

export const parsePi = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  const sessionId = fileSessionId(candidate);
  const events = parseJsonLines(await readFile(candidate.path, "utf8")).flatMap((line, index) => {
    const message = asRecord(line.message);
    if (string(message?.role) !== "assistant") return [];
    const usage = asRecord(message?.usage);
    if (!usage) return [];
    const tokens = standardTokens(usage);
    return hasTokens(tokens)
      ? [event(sessionId, index, {
          timestamp: line.timestamp, fallbackTimestamp: candidate.mtime, model: string(message?.model), tokens,
          costUsd: number(nested(usage, "cost", "total")) || null,
        })]
      : [];
  });
  return oneOrNone(rawSession(candidate, sessionId, events));
};

export const parseQwen = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  const sessionId = fileSessionId(candidate);
  const events = parseJsonLines(await readFile(candidate.path, "utf8")).flatMap((line, index) => {
    if (string(line.type) !== "assistant") return [];
    const usage = asRecord(line.usageMetadata);
    if (!usage) return [];
    const prompt = number(usage.promptTokenCount, usage.prompt_token_count);
    const output = number(usage.candidatesTokenCount, usage.candidates_token_count);
    const reasoning = number(usage.thoughtsTokenCount, usage.thoughts_token_count);
    const tokens = toTokens({
      inputTokens: prompt, outputTokens: output, reasoningTokens: reasoning,
      cacheReadTokens: number(usage.cachedContentTokenCount, usage.cached_content_token_count),
    });
    return hasTokens(tokens)
      ? [event(sessionId, index, { timestamp: line.timestamp, fallbackTimestamp: candidate.mtime, model: string(line.model) ?? "unknown", tokens })]
      : [];
  });
  return oneOrNone(rawSession(candidate, sessionId, events));
};

/**
 * agy (Google Antigravity CLI): one conversation per folder,
 * brain/<id>/.system_generated/logs/transcript_full.jsonl. Each PLANNER_RESPONSE
 * step carries input (excluding cache), cache-read and output tokens. The
 * transcript names no model, so usage is filed under "agy".
 */
/** agy wraps the typed request in <USER_REQUEST>, next to metadata blocks; count what's inside. */
const agyWords = (raw: string) => {
  const request = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(raw)?.[1];
  return promptWordCount(request ?? raw);
};

export const parseAgy = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  const parts = candidate.path.split(/[\\/]/);
  const brain = parts.lastIndexOf("brain");
  const sessionId = `agy-${brain >= 0 ? parts[brain + 1] : fileSessionId(candidate)}`;
  const events = parseJsonLines(await readFile(candidate.path, "utf8")).flatMap((line, index) => {
    if (string(line.type) === "USER_INPUT") {
      return [plainEvent(sessionId, `user:${index}`, "user", timestamp(line.created_at, candidate.mtime), { words: agyWords(contentText(line.content)) })];
    }
    if (string(line.type) !== "PLANNER_RESPONSE") return [];
    const tokens = toTokens({
      inputTokens: number(line.input_tokens),
      outputTokens: number(line.output_tokens),
      cacheReadTokens: number(line.cache_read_tokens),
      cacheWriteTokens: 0,
    });
    return hasTokens(tokens)
      ? [event(sessionId, index, { timestamp: line.created_at, fallbackTimestamp: candidate.mtime, model: "agy", tokens })]
      : [];
  });
  return oneOrNone(rawSession(candidate, sessionId, events, "agy"));
};

/* ---------------- DeepSeek Harness, Grok, Cursor ----------------
   These parsers read numbers only (tokens, model, time, counts). Message text
   is never kept: events carry text: null. */

const msIso = (ms: unknown, fallback: number): string => {
  const value = typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? ms : fallback;
  return new Date(value < 1e12 ? value * 1000 : value).toISOString();
};

const plainEvent = (
  sessionId: string,
  id: string,
  kind: SessionEvent["kind"],
  at: string,
  extra: Partial<SessionEvent> = {},
): SessionEvent => ({
  id: `${sessionId}:${id}`,
  sessionId,
  kind,
  timestamp: at,
  role: kind === "user" ? "user" : kind === "assistant" ? "assistant" : null,
  text: null,
  toolName: null,
  toolInput: null,
  toolOutput: null,
  model: null,
  parentId: null,
  messageId: null,
  isDelta: false,
  tokens: null,
  costUsd: null,
  ...extra,
});

const readSessionText = async (path: string): Promise<string> => {
  const bytes = await readFile(path);
  return path.endsWith(".zstd") || path.endsWith(".zst") ? Bun.zstdDecompressSync(bytes).toString("utf8") : bytes.toString("utf8");
};

/**
 * DeepSeek Harness (dsh): ~/.dsh/sessions/<project>/<id>/session[.vN].jsonl[.zstd].
 * Header line {type:"session", id, cwd}; then {type, seq, time (ms), data}.
 * The model comes from request/header → data.header.config.model; usage from
 * assistant/chunk (chunk.type "usage"), assistant/message and
 * compaction/summary, with the last sample per (turn, step) winning.
 */
export const parseDeepseek = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  const lines = parseJsonLines(await readSessionText(candidate.path));
  const header = lines[0] && string(lines[0].type) === "session" ? lines[0] : null;
  const sessionId = `dsh-${string(header?.id) ?? basename(dirname(candidate.path))}`;
  let model: string | null = null;
  const samples = new Map<string, { usage: JsonRecord; at: string; model: string | null }>();
  const events: SessionEvent[] = [];
  lines.forEach((line, index) => {
    const type = string(line.type);
    const data = asRecord(line.data);
    const at = msIso(line.time, candidate.mtime);
    if (!type || !data) return;
    if (type === "request/header") {
      model = string(nested(data, "header", "config", "model")) ?? model;
      return;
    }
    if (type === "user/message" && string(nested(data, "source", "kind")) === "user") {
      events.push(plainEvent(sessionId, `user:${index}`, "user", at, { words: promptWordCount(contentText(data.content)) }));
      return;
    }
    if (type === "tool/call") {
      events.push(plainEvent(sessionId, `tool:${index}`, "tool_call", at, { toolName: string(data.name) }));
      return;
    }
    let usage: JsonRecord | null = null;
    let key = "";
    let sampleModel = model;
    if (type === "assistant/chunk" && string(nested(data, "chunk", "type")) === "usage") {
      usage = asRecord(nested(data, "chunk", "usage"));
      key = `${number(data.turn)}:${number(data.step)}`;
    } else if (type === "assistant/message" && data.usage) {
      usage = asRecord(data.usage);
      key = `${number(data.turn)}:${number(data.step)}`;
    } else if (type === "compaction/summary") {
      usage = asRecord(data.usage);
      key = `compaction:${string(data.compactionId) ?? index}`;
      sampleModel = string(data.model) ?? model;
    }
    if (usage) samples.set(key, { usage, at, model: sampleModel });
  });
  let n = 0;
  for (const { usage, at, model: sampleModel } of samples.values()) {
    const tokens = toTokens({
      inputTokens: number(usage.inputTokens),
      outputTokens: number(usage.outputTokens),
      cacheReadTokens: number(usage.cacheReadTokens),
      cacheWriteTokens: number(usage.cacheWriteTokens),
    });
    if (!hasTokens(tokens)) continue;
    events.push(event(sessionId, n++, { timestamp: at, fallbackTimestamp: candidate.mtime, model: sampleModel ?? "deepseek", tokens }));
  }
  events.sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? ""));
  return oneOrNone(rawSession(candidate, sessionId, events, model));
};

/** Every object in a JSON value that looks like a Grok usage record. */
const grokUsageRecords = (value: unknown, out: JsonRecord[] = [], depth = 0): JsonRecord[] => {
  if (depth > 12) return out;
  const record = asRecord(value);
  if (record) {
    if ("inputTokens" in record && "outputTokens" in record && "totalTokens" in record) {
      out.push(record);
      return out;
    }
    for (const child of Object.values(record)) grokUsageRecords(child, out, depth + 1);
  } else if (Array.isArray(value)) {
    for (const child of value) grokUsageRecords(child, out, depth + 1);
  }
  return out;
};

/**
 * Grok CLI (xAI): ~/.grok/sessions/<cwd>/<id>/updates.jsonl (ACP update
 * stream). Usage records carry inputTokens (cachedReadTokens is part of it),
 * outputTokens, totalTokens, reasoningTokens, costUsdTicks (1e10 per USD) and
 * modelUsage {model: …}; times are in _meta.agentTimestampMs.
 */
export const parseGrok = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  const dir = dirname(candidate.path);
  const sessionId = `grok-${basename(dir)}`;
  let fallbackModel: string | null = null;
  try {
    const summary = asRecord(JSON.parse(await readFile(`${dir}/summary.json`, "utf8")) as unknown);
    fallbackModel = string(summary?.current_model_id);
  } catch {
    // No summary; the model comes from usage records.
  }
  const seen = new Set<string>();
  const events: SessionEvent[] = [];
  let lastAt = candidate.mtime;
  parseJsonLines(await readFile(candidate.path, "utf8")).forEach((line, index) => {
    const ms = number(nested(line, "params", "_meta", "agentTimestampMs"), nested(line, "params", "update", "_meta", "agentTimestampMs"));
    if (ms > 0) lastAt = ms;
    const at = msIso(lastAt, candidate.mtime);
    const update = string(nested(line, "params", "update", "sessionUpdate"));
    if (update === "tool_call") {
      events.push(plainEvent(sessionId, `tool:${index}`, "tool_call", at, { toolName: string(nested(line, "params", "update", "title")) }));
    } else if (update === "user_message_chunk" || update === "user_message") {
      events.push(plainEvent(sessionId, `user:${index}`, "user", at));
    }
    const found = grokUsageRecords(line);
    const preferred = found.filter((u) => "costUsdTicks" in u || "modelUsage" in u);
    for (const usage of preferred.length > 0 ? preferred : found) {
      const input = number(usage.inputTokens);
      const output = number(usage.outputTokens);
      const cached = Math.min(input, number(usage.cachedReadTokens));
      const reasoning = number(usage.reasoningTokens);
      const total = number(usage.totalTokens);
      const key = [input, output, total, cached, number(usage.costUsdTicks), number(usage.modelCalls)].join(":");
      if (seen.has(key)) continue;
      seen.add(key);
      const modelUsage = asRecord(usage.modelUsage);
      const model = (modelUsage && Object.keys(modelUsage)[0]) || fallbackModel || "grok";
      const tokens = toTokens({
        inputTokens: input - cached,
        outputTokens: output,
        cacheReadTokens: cached,
        // Counted separately only when the total says it isn't inside output.
        reasoningTokens: total > input + output ? reasoning : 0,
      });
      if (!hasTokens(tokens)) continue;
      const ticks = number(usage.costUsdTicks);
      events.push(event(sessionId, index, { timestamp: msIso(lastAt, candidate.mtime), fallbackTimestamp: candidate.mtime, model, tokens, costUsd: ticks > 0 ? ticks / 1e10 : null, id: `${sessionId}:usage:${key}` }));
    }
  });
  return oneOrNone(rawSession(candidate, sessionId, events, fallbackModel));
};

const CURSOR_CHAT_ROOTS = ["~/.cursor/chats", "~/.config/cursor/chats"];

/** Cursor keeps session metadata (hex-encoded JSON at meta key "0") in chats/<hash>/<id>/store.db. */
const cursorMeta = async (id: string): Promise<{ createdAt: number | null; model: string | null }> => {
  const home = Bun.env.HOME ?? Bun.env.USERPROFILE ?? "";
  for (const root of CURSOR_CHAT_ROOTS) {
    const base = root.replace(/^~/, home);
    const stores: string[] = [];
    try {
      for await (const path of new Bun.Glob(`*/${id}/store.db`).scan({ cwd: base, absolute: true })) stores.push(path);
    } catch {
      continue; // No chats folder here.
    }
    for (const path of stores) {
      try {
        const db = new Database(path, { readonly: true });
        try {
          const row = db.query("SELECT value FROM meta WHERE key = '0' LIMIT 1").get() as { value: string | Uint8Array } | null;
          if (!row) continue;
          const hex = typeof row.value === "string" ? row.value : Buffer.from(row.value).toString("utf8");
          const meta = asRecord(JSON.parse(Buffer.from(hex, "hex").toString("utf8")) as unknown);
          const created = number(meta?.createdAt);
          const model = string(meta?.lastUsedModel);
          return { createdAt: created > 0 ? created : null, model: model && model !== "default" ? model : null };
        } finally {
          db.close();
        }
      } catch {
        // Unreadable store; fall back to the transcript alone.
      }
    }
  }
  return { createdAt: null, model: null };
};

/**
 * Cursor CLI / Agents window: ~/.cursor/projects/<project>/agent-transcripts/<id>/<id>.jsonl.
 * Cursor keeps token usage on its servers, so sessions count messages, tool
 * calls, model and time only (tokens and spend stay at zero).
 */
export const parseCursor = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  const id = basename(candidate.path).replace(/\.jsonl$/, "");
  const sessionId = `cursor-${id}`;
  const lines = parseJsonLines(await readFile(candidate.path, "utf8"));
  const meta = await cursorMeta(id);
  const end = candidate.mtime;
  const start = meta.createdAt ? Math.min(meta.createdAt < 1e12 ? meta.createdAt * 1000 : meta.createdAt, end) : end;
  const events: SessionEvent[] = [];
  lines.forEach((line, index) => {
    const role = string(line.role);
    if (role !== "user" && role !== "assistant") return;
    // No per-line times: spread the lines between the session's start and its last write.
    const at = new Date(start + ((end - start) * index) / Math.max(1, lines.length - 1)).toISOString();
    let words: number | undefined;
    if (role === "user") {
      // Cursor wraps the typed prompt in <user_query>; count what's inside.
      const raw = contentText(nested(line, "message", "content"));
      words = promptWordCount(/<user_query>([\s\S]*?)<\/user_query>/.exec(raw)?.[1] ?? raw);
    }
    events.push(plainEvent(sessionId, `msg:${index}`, role, at, role === "assistant" ? { model: meta.model ?? "cursor" } : { words }));
    if (role === "assistant") {
      for (const [k, part] of asArray(nested(line, "message", "content")).entries()) {
        if (string(asRecord(part)?.type) === "tool_use") {
          events.push(plainEvent(sessionId, `tool:${index}:${k}`, "tool_call", at, { toolName: string(asRecord(part)?.name) }));
        }
      }
    }
  });
  return oneOrNone(rawSession(candidate, sessionId, events, meta.model));
};

/**
 * ZCode (Z.ai): ~/.zcode/cli/db/db.sqlite. One row per model request in
 * model_usage; input_tokens includes cache reads (and, in some layouts, cache
 * writes: computed_total_tokens tells which). Only completed requests count.
 * Prompt and response content are never read.
 */
export const parseZcode = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  let db: Database | null = null;
  try {
    db = new Database(candidate.path, { readonly: true });
    const columns = (table: string) =>
      new Set((db?.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name));
    const usageCols = columns("model_usage");
    if (!usageCols.has("session_id") || !usageCols.has("input_tokens")) return [];
    const col = (name: string) => (usageCols.has(name) ? name : "NULL");
    const at = usageCols.has("started_at") ? "started_at" : col("completed_at");
    const rows = db.query(`
      SELECT id, session_id, ${at} AS at, ${col("model_id")} AS model, ${col("status")} AS status,
             input_tokens, ${col("output_tokens")} AS output, ${col("reasoning_tokens")} AS reasoning,
             ${col("cache_read_input_tokens")} AS cache_read, ${col("cache_creation_input_tokens")} AS cache_write,
             ${col("computed_total_tokens")} AS computed
      FROM model_usage`).all() as JsonRecord[];
    const sessionCols = columns("session");
    const dirs = new Map<string, string>();
    if (sessionCols.has("id") && sessionCols.has("directory")) {
      for (const row of db.query("SELECT id, directory FROM session").all() as JsonRecord[]) {
        const dir = string(row.directory);
        if (dir) dirs.set(String(row.id), dir);
      }
    }
    const bySession = new Map<string, SessionEvent[]>();
    const models = new Map<string, string>();
    for (const row of rows) {
      const status = string(row.status);
      if (status && status !== "completed") continue;
      const sessionId = string(row.session_id);
      if (!sessionId) continue;
      const input = number(row.input_tokens);
      const output = number(row.output);
      const reasoning = number(row.reasoning);
      const cacheRead = Math.min(input, number(row.cache_read));
      const cacheWrite = number(row.cache_write);
      const computed = number(row.computed);
      // If ZCode's own total doesn't add the cache writes on top, they are inside input_tokens.
      const writesInsideInput = computed > 0 && cacheWrite > 0 && computed === input + output + reasoning;
      const fresh = Math.max(0, input - cacheRead - (writesInsideInput ? cacheWrite : 0));
      const tokens = toTokens({ inputTokens: fresh, outputTokens: output, cacheReadTokens: cacheRead, cacheWriteTokens: cacheWrite, reasoningTokens: reasoning });
      if (!hasTokens(tokens)) continue;
      const model = string(row.model) ?? "glm";
      const id = `zcode-${sessionId}`;
      const list = bySession.get(id) ?? [];
      list.push(event(id, list.length, { timestamp: msIso(number(row.at), candidate.mtime), fallbackTimestamp: candidate.mtime, model, tokens, id: `${id}:${String(row.id)}` }));
      bySession.set(id, list);
      models.set(id, model);
    }
    return [...bySession.entries()].flatMap(([id, events]) => {
      const session = rawSession(candidate, id, events, models.get(id) ?? null);
      if (!session) return [];
      session.metadata.cwd = dirs.get(id.slice("zcode-".length)) ?? null;
      return [session];
    });
  } catch {
    return [];
  } finally {
    db?.close();
  }
};
