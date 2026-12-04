import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SessionSource } from "../../shared/schema";
import { normalizeSession } from "../normalizer";
import { parseFile } from "./index";

const sessionFrom = async (source: SessionSource, lines: unknown[]) => {
  const dir = mkdtempSync(join(tmpdir(), `aiw-prompts-${source}-`));
  try {
    const path = join(dir, "session.jsonl");
    writeFileSync(path, lines.map((line) => JSON.stringify(line)).join("\n"));
    const { mtimeMs, size } = statSync(path);
    const [parsed] = await parseFile({ path, source, mtime: mtimeMs, size });
    if (!parsed) throw new Error("not parsed");
    return normalizeSession(parsed).session;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("Claude: only typed prompts count, not tool results, subagent briefs or meta messages", async () => {
  const at = "2026-03-01T10:00:00.000Z";
  const session = await sessionFrom("claude", [
    { type: "user", uuid: "1", timestamp: at, message: { role: "user", content: "fix the login bug please" } },
    { type: "assistant", uuid: "2", timestamp: at, message: { role: "assistant", content: [{ type: "tool_use", id: "t", name: "Bash", input: {} }] } },
    { type: "user", uuid: "3", timestamp: at, toolUseResult: {}, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "many words of output here" }] } },
    { type: "user", uuid: "4", timestamp: at, isMeta: true, message: { role: "user", content: "skill instructions injected by the tool" } },
    { type: "user", uuid: "5", timestamp: at, isSidechain: true, message: { role: "user", content: "a brief written by the main agent" } },
    { type: "user", uuid: "6", timestamp: at, message: { role: "user", content: [{ type: "text", text: "and add a test" }] } },
  ]);
  expect(session.prompts).toEqual({ count: 2, words: 9, longest: 5 });
});

test("Codex: exec runs don't count, and a prompt logged twice counts once", async () => {
  const at = "2026-03-01T10:00:00.000Z";
  const prompt = (text: string) => [
    { type: "response_item", timestamp: at, payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } },
    { type: "event_msg", timestamp: at, payload: { type: "user_message", message: text } },
  ];
  const interactive = await sessionFrom("codex", [
    { type: "session_meta", timestamp: at, payload: { id: "a", originator: "codex_cli_rs", cwd: "/w" } },
    ...prompt("rename the helper"),
    ...prompt("now run the tests again"),
  ]);
  expect(interactive.prompts).toEqual({ count: 2, words: 8, longest: 5 });
  const exec = await sessionFrom("codex", [
    { type: "session_meta", timestamp: at, payload: { id: "b", originator: "codex_exec", source: "exec", cwd: "/w" } },
    ...prompt("a long brief written by a script"),
  ]);
  expect(exec.prompts?.count ?? 0).toBe(0);
});
