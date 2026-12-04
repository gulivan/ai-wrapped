import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SessionSource } from "../../shared/schema";
import { normalizeSession } from "../normalizer";
import { parseFile } from "./index";

const fixture = (name: string): string => mkdtempSync(join(tmpdir(), `ai-stats-${name}-`));

const parse = async (path: string, source: SessionSource) => {
  const fileStat = statSync(path);
  return parseFile({ path, source, mtime: fileStat.mtimeMs, size: fileStat.size });
};

const firstSession = async (path: string, source: SessionSource) => {
  const sessions = await parse(path, source);
  expect(sessions).toHaveLength(1);
  const parsed = sessions[0];
  expect(parsed).toBeDefined();
  if (!parsed) throw new Error("Expected parsed session");
  return normalizeSession(parsed).session;
};

describe("additional harness parsers", () => {
  test("parses DeepSeek Harness usage (zstd, last sample per step wins, no prompt text)", async () => {
    const dir = fixture("dsh");
    try {
      const sessionDir = join(dir, "--home-me-app--", "session-1");
      mkdirSync(sessionDir, { recursive: true });
      const lines = [
        { type: "session", version: 4, id: "s-1", cwd: "/home/me/app" },
        { type: "request/header", seq: 1, time: 1750000000000, data: { header: { config: { model: "deepseek-v4-pro" } } } },
        { type: "user/message", seq: 2, time: 1750000001000, data: { source: { kind: "user" }, content: [{ type: "text", text: "secret prompt" }] } },
        { type: "assistant/chunk", seq: 3, time: 1750000002000, data: { turn: 1, step: 1, chunk: { type: "usage", usage: { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0 } } } },
        { type: "assistant/message", seq: 4, time: 1750000003000, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 40, cacheReadTokens: 500, cacheWriteTokens: 5 } } },
        { type: "tool/call", seq: 5, time: 1750000004000, data: { turn: 1, step: 1, name: "bash", arguments: "{}" } },
      ].map((l) => JSON.stringify(l)).join("\n");
      const path = join(sessionDir, "session.v4.jsonl.zstd");
      writeFileSync(path, Bun.zstdCompressSync(Buffer.from(lines)));
      const sessions = await parse(path, "deepseek");
      expect(JSON.stringify(sessions)).not.toContain("secret prompt");
      const session = await firstSession(path, "deepseek");
      expect(session.modelUsage[0]?.model).toBe("deepseek-v4-pro");
      expect(session.totalTokens).toMatchObject({ inputTokens: 100, outputTokens: 40, cacheReadTokens: 500, cacheWriteTokens: 5 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses Grok CLI updates (cached input split out, cost from ticks)", async () => {
    const dir = fixture("grok");
    try {
      const sessionDir = join(dir, "%2Fhome%2Fme", "019a-session");
      mkdirSync(sessionDir, { recursive: true });
      writeFileSync(join(sessionDir, "summary.json"), JSON.stringify({ current_model_id: "grok-4.5" }));
      const usage = { inputTokens: 1000, outputTokens: 200, totalTokens: 1200, cachedReadTokens: 600, costUsdTicks: 25_000_000_000, modelUsage: { "grok-code-2": {} } };
      const path = join(sessionDir, "updates.jsonl");
      writeFileSync(path, [
        { params: { _meta: { agentTimestampMs: 1750000000000 }, update: { sessionUpdate: "user_message_chunk", content: { text: "secret" } } } },
        { params: { _meta: { agentTimestampMs: 1750000005000 }, update: { sessionUpdate: "tool_call", title: "Read file" } } },
        { params: { _meta: { agentTimestampMs: 1750000009000, usage } } },
        { params: { _meta: { agentTimestampMs: 1750000010000, usage } } },
      ].map((l) => JSON.stringify(l)).join("\n"));
      const session = await firstSession(path, "grok");
      expect(session.modelUsage[0]?.model).toBe("grok-code-2");
      expect(session.totalTokens).toMatchObject({ inputTokens: 400, outputTokens: 200, cacheReadTokens: 600 });
      expect(session.totalCostUsd).toBeCloseTo(2.5);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses Cursor transcripts as messages and tool calls (no tokens on disk)", async () => {
    const dir = fixture("cursor");
    try {
      const transcripts = join(dir, "proj", "agent-transcripts", "abc");
      mkdirSync(transcripts, { recursive: true });
      const path = join(transcripts, "abc.jsonl");
      writeFileSync(path, [
        { role: "user", message: { content: [{ type: "text", text: "<user_query>secret</user_query>" }] } },
        { role: "assistant", message: { content: [{ type: "text", text: "ok" }, { type: "tool_use", name: "Shell", input: { command: "ls" } }] } },
        { role: "assistant", message: { content: [{ type: "text", text: "done" }] } },
      ].map((l) => JSON.stringify(l)).join("\n"));
      const sessions = await parse(path, "cursor");
      expect(JSON.stringify(sessions)).not.toContain("secret");
      const session = await firstSession(path, "cursor");
      expect(session.messageCount).toBe(3);
      expect(session.toolCallCount).toBe(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses ZCode (Z.ai) model_usage rows per session, skipping failed requests", async () => {
    const dir = fixture("zcode");
    try {
      const path = join(dir, "db.sqlite");
      const db = new Database(path);
      db.run("CREATE TABLE session (id TEXT, directory TEXT)");
      db.run("CREATE TABLE model_usage (id TEXT, session_id TEXT, started_at INTEGER, model_id TEXT, status TEXT, input_tokens INTEGER, output_tokens INTEGER, reasoning_tokens INTEGER, cache_creation_input_tokens INTEGER, cache_read_input_tokens INTEGER, computed_total_tokens INTEGER)");
      db.run("INSERT INTO session VALUES ('sess_a', '/home/me/app'), ('sess_b', '/home/me/other')");
      // Cache reads inside input; writes on top (ZCode total = input + output + reasoning + writes).
      db.run("INSERT INTO model_usage VALUES ('r1', 'sess_a', 1750000000000, 'glm-5.3', 'completed', 1000, 100, 10, 50, 600, 1160)");
      // Writes inside input too (total excludes them).
      db.run("INSERT INTO model_usage VALUES ('r2', 'sess_a', 1750000001000, 'glm-5.3', 'completed', 1000, 100, 0, 200, 300, 1100)");
      db.run("INSERT INTO model_usage VALUES ('r3', 'sess_a', 1750000002000, 'glm-5.3', 'error', 0, 0, 0, 0, 0, 0)");
      db.run("INSERT INTO model_usage VALUES ('r4', 'sess_b', 1750000003000, 'glm-5.3-flash', 'completed', 10, 5, 0, 0, 0, 15)");
      db.close();
      const sessions = await parse(path, "zcode");
      expect(sessions).toHaveLength(2);
      const a = normalizeSession(sessions.find((x) => x.sessionId === "zcode-sess_a")!).session;
      // r1: fresh 1000-600=400, read 600, write 50, out 100, reasoning 10; r2: fresh 1000-300-200=500, read 300, write 200, out 100.
      expect(a.totalTokens).toMatchObject({ inputTokens: 900, outputTokens: 200, cacheReadTokens: 900, cacheWriteTokens: 250, reasoningTokens: 10 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses agy (Antigravity CLI) planner usage", async () => {
    const dir = fixture("agy");
    try {
      const logs = join(dir, "brain", "conv-123", ".system_generated", "logs");
      mkdirSync(logs, { recursive: true });
      const path = join(logs, "transcript_full.jsonl");
      writeFileSync(path, [
        JSON.stringify({ step_index: 0, type: "USER_INPUT", created_at: "2026-07-01T12:00:00Z", content: "hi" }),
        JSON.stringify({ step_index: 1, type: "PLANNER_RESPONSE", created_at: "2026-07-01T12:00:05Z", input_tokens: 100, cache_read_tokens: 400, output_tokens: 50 }),
        JSON.stringify({ step_index: 2, type: "PLANNER_RESPONSE", created_at: "2026-07-01T12:01:00Z", input_tokens: 20, cache_read_tokens: 0, output_tokens: 10 }),
      ].join("\n"));
      const session = await firstSession(path, "agy");
      expect(session.id).toContain("conv-123");
      expect(session.totalTokens).toMatchObject({ inputTokens: 120, outputTokens: 60, cacheReadTokens: 400 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses Amp thread usage", async () => {
    const dir = fixture("amp");
    try {
      const path = join(dir, "T-thread.json");
      writeFileSync(path, JSON.stringify({
        id: "amp-thread",
        usageLedger: { events: [{ id: "evt", timestamp: "2026-07-01T12:00:00Z", model: "gpt-5.6", tokens: { input: 10, output: 5 } }] },
      }));
      const session = await firstSession(path, "amp");
      expect(session.modelUsage[0]?.model).toBe("gpt-5.6");
      expect(session.totalTokens).toMatchObject({ inputTokens: 10, outputTokens: 5 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses Codebuff assistant usage", async () => {
    const dir = fixture("codebuff");
    try {
      const path = join(dir, "chat-messages.json");
      writeFileSync(path, JSON.stringify([{
        id: "message", role: "assistant", timestamp: "2026-07-01T12:00:00Z",
        metadata: { model: "claude-fable-5", usage: { inputTokens: 10, outputTokens: 5, cacheReadInputTokens: 3 } },
      }]));
      const session = await firstSession(path, "codebuff");
      expect(session.modelUsage[0]?.model).toBe("claude-fable-5");
      expect(session.totalTokens).toMatchObject({ inputTokens: 10, outputTokens: 5, cacheReadTokens: 3 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses Goose sessions from SQLite", async () => {
    const dir = fixture("goose");
    try {
      const path = join(dir, "sessions.db");
      const db = new Database(path);
      db.exec("CREATE TABLE sessions (id TEXT, model_config_json TEXT, created_at TEXT, input_tokens INTEGER, output_tokens INTEGER, total_tokens INTEGER, accumulated_input_tokens INTEGER, accumulated_output_tokens INTEGER, accumulated_total_tokens INTEGER)");
      db.query("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run("goose-1", '{"model_name":"gpt-5.6-terra"}', "2026-07-01 12:00:00", 0, 0, 0, 10, 5, 18);
      db.close();
      const session = await firstSession(path, "goose");
      expect(session.modelUsage[0]?.model).toBe("gpt-5.6-terra");
      expect(session.totalTokens).toMatchObject({ inputTokens: 10, outputTokens: 5, reasoningTokens: 3 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses Hermes sessions from SQLite", async () => {
    const dir = fixture("hermes");
    try {
      const path = join(dir, "state.db");
      const db = new Database(path);
      db.exec("CREATE TABLE sessions (id TEXT, model TEXT, started_at REAL, message_count INTEGER, input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, reasoning_tokens INTEGER, estimated_cost_usd REAL, actual_cost_usd REAL)");
      db.query("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run("hermes-1", "gpt-5.6-sol", 1_783_000_000, 2, 10, 5, 3, 1, 2, 0.1, 0.2);
      db.close();
      const session = await firstSession(path, "hermes");
      expect(session.modelUsage[0]?.model).toBe("gpt-5.6-sol");
      expect(session.totalCostUsd).toBe(0.2);
      expect(session.totalTokens).toMatchObject({ cacheReadTokens: 3, cacheWriteTokens: 1, reasoningTokens: 2 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses Kilo messages from SQLite", async () => {
    const dir = fixture("kilo");
    try {
      const path = join(dir, "kilo.db");
      const db = new Database(path);
      db.exec("CREATE TABLE message (id TEXT, session_id TEXT, data TEXT)");
      db.query("INSERT INTO message VALUES (?, ?, ?)").run("row-1", "kilo-1", JSON.stringify({
        id: "message-1", role: "assistant", modelID: "claude-fable-5", time: { created: 1_783_000_000_000 },
        tokens: { input: 10, output: 5, reasoning: 2, cache: { read: 3, write: 1 } }, cost: 0.2,
      }));
      db.close();
      const session = await firstSession(path, "kilo");
      expect(session.modelUsage[0]?.model).toBe("claude-fable-5");
      expect(session.totalTokens).toMatchObject({ inputTokens: 10, outputTokens: 5, cacheReadTokens: 3, cacheWriteTokens: 1, reasoningTokens: 2 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses Kimi wire usage", async () => {
    const dir = fixture("kimi");
    try {
      const path = join(dir, "wire.jsonl");
      writeFileSync(path, JSON.stringify({ type: "usage.record", usage_scope: "turn", time: 1_783_000_000_000, model: "kimi-code/k2", usage: { input_other: 10, output: 5, input_cache_read: 3, input_cache_creation: 1 } }) + "\n");
      const session = await firstSession(path, "kimi");
      expect(session.modelUsage[0]?.model).toBe("k2");
      expect(session.totalTokens).toMatchObject({ inputTokens: 10, outputTokens: 5, cacheReadTokens: 3, cacheWriteTokens: 1 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses OpenClaw model changes and assistant usage", async () => {
    const dir = fixture("openclaw");
    try {
      const path = join(dir, "session.jsonl");
      writeFileSync(path, [
        JSON.stringify({ type: "model_change", data: { modelId: "gpt-5.6-terra" } }),
        JSON.stringify({ type: "message", message: { role: "assistant", timestamp: 1_783_000_000_000, usage: { input: 10, output: 5, cacheRead: 3, cacheWrite: 1, cost: { total: 0.2 } } } }),
      ].join("\n"));
      const session = await firstSession(path, "openclaw");
      expect(session.modelUsage[0]?.model).toBe("gpt-5.6-terra");
      expect(session.totalCostUsd).toBe(0.2);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses pi assistant usage", async () => {
    const dir = fixture("pi");
    try {
      const path = join(dir, "session.jsonl");
      writeFileSync(path, JSON.stringify({ timestamp: "2026-07-01T12:00:00Z", message: { role: "assistant", model: "gpt-5.6-sol", usage: { input: 10, output: 5, cacheRead: 3, cacheWrite: 1, cost: { total: 0.2 } } } }) + "\n");
      const session = await firstSession(path, "pi");
      expect(session.modelUsage[0]?.model).toBe("gpt-5.6-sol");
      expect(session.totalCostUsd).toBe(0.2);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("parses Qwen assistant usage metadata", async () => {
    const dir = fixture("qwen");
    try {
      const path = join(dir, "chat.jsonl");
      writeFileSync(path, JSON.stringify({ type: "assistant", timestamp: "2026-07-01T12:00:00Z", model: "qwen3-coder", usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 2, cachedContentTokenCount: 3 } }) + "\n");
      const session = await firstSession(path, "qwen");
      expect(session.modelUsage[0]?.model).toBe("qwen3-coder");
      expect(session.totalTokens).toMatchObject({ inputTokens: 10, outputTokens: 5, reasoningTokens: 2, cacheReadTokens: 3 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
