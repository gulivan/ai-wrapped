import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Runs real scans in a child process with its own HOME, so the user's
// ~/.ai-wrapped and agent logs are never touched.
const SCRIPT = `
const { runScan } = await import(${JSON.stringify(join(import.meta.dir, "scan.ts"))});
const { readDailyStore } = await import(${JSON.stringify(join(import.meta.dir, "store.ts"))});
await runScan({ timeZone: "UTC" });
const daily = await readDailyStore();
const sum = (key) => Object.values(daily).reduce((total, day) => total + (day.totals?.[key] ?? 0), 0);
console.log(JSON.stringify({ input: sum("inputTokens"), output: sum("outputTokens"), sessions: sum("sessions") }));
`;

const scanIn = async (home: string) => {
  const proc = Bun.spawn(["bun", "-e", SCRIPT], {
    env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: "", T3_HOME: "", CODEX_HOME: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return JSON.parse(out.trim().split("\n").pop() ?? "{}") as { input: number; output: number; sessions: number };
};

const assistant = (id: string, at: string, input: number, output: number, block: string) => ({
  type: "assistant",
  uuid: `${id}-${block}`,
  sessionId: "x",
  timestamp: at,
  requestId: `req-${id}`,
  message: { id, role: "assistant", model: "claude-sonnet-4-5", content: [{ type: block }], usage: { input_tokens: input, output_tokens: output } },
});
const user = (uuid: string, at: string, text: string) => ({ type: "user", uuid, sessionId: "x", timestamp: at, message: { role: "user", content: text } });
const write = (path: string, lines: unknown[]) => writeFileSync(path, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");

test("a message logged on several lines, and copied into a fork, counts once; later scans keep other sessions", async () => {
  const home = mkdtempSync(join(tmpdir(), "aiw-scan-"));
  try {
    const project = join(home, ".claude", "projects", "-work-app");
    mkdirSync(project, { recursive: true });
    const first = [
      user("u1", "2026-03-01T10:00:00Z", "hello there"),
      // One message, three lines (thinking, text, tool call); output grows while streaming.
      assistant("msg_a", "2026-03-01T10:00:05Z", 1000, 10, "thinking"),
      assistant("msg_a", "2026-03-01T10:00:06Z", 1000, 50, "text"),
      assistant("msg_a", "2026-03-01T10:00:07Z", 1000, 80, "tool_use"),
    ];
    write(join(project, "b-original.jsonl"), first);
    expect(await scanIn(home)).toEqual({ input: 1000, output: 80, sessions: 1 });

    // A fork copies the history and goes on; the copy sorts first by path.
    write(join(project, "a-fork.jsonl"), [...first, user("u2", "2026-03-01T11:00:00Z", "and now"), assistant("msg_b", "2026-03-01T11:00:05Z", 2000, 20, "text")]);
    expect(await scanIn(home)).toEqual({ input: 3000, output: 100, sessions: 2 });

    // Another session on the same day; the earlier ones must stay counted.
    write(join(project, "c-other.jsonl"), [user("u3", "2026-03-01T12:00:00Z", "hi"), assistant("msg_c", "2026-03-01T12:00:05Z", 500, 5, "text")]);
    expect(await scanIn(home)).toEqual({ input: 3500, output: 105, sessions: 3 });

    // T3 Code remembers a deleted log: its copy of msg_a is already counted,
    // msg_old is new. A row for a file we can still read is ignored.
    const t3 = join(home, ".t3", "userdata");
    mkdirSync(t3, { recursive: true });
    const row = (at: string, input: number, output: number, id: string) => [Date.parse(at), 0, 0, input, 0, 0, output, 0, id, null, 0, null];
    writeFileSync(
      join(t3, "usage-scan-cache-v17.json"),
      JSON.stringify({
        version: 17,
        models: ["claude-sonnet-4-5"],
        files: {
          [join(project, "b-original.jsonl")]: { p: "claude", r: [row("2026-03-01T10:00:07Z", 1000, 80, "msg_a:req-msg_a")] },
          [join(project, "z-deleted.jsonl")]: {
            p: "claude",
            r: [row("2026-02-01T09:00:00Z", 1000, 80, "msg_a:req-msg_a"), row("2026-02-01T09:05:00Z", 700, 7, "msg_old:req-old")],
          },
        },
      }),
    );
    expect(await scanIn(home)).toEqual({ input: 4200, output: 112, sessions: 4 });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}, 60_000);
