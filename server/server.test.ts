import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeShareData, type SharePayload } from "../src/shared/shareData";

const PORT = 18_000 + Math.floor(Math.random() * 2000);
const ORIGIN = `http://127.0.0.1:${PORT}`;
let dir = "";
let proc: Bun.Subprocess | null = null;

const payload: SharePayload = {
  v: 1,
  range: "year:2026",
  dateFrom: "2026-01-01",
  dateTo: "2026-01-03",
  totalSessions: 3,
  totalCostUsd: 1.5,
  totalTokens: 3000,
  totalToolCalls: 9,
  totalDurationMs: 60_000,
  averageSessionDurationMs: 20_000,
  longestSessionEstimateMs: 30_000,
  currentStreakDays: 2,
  currentStreakStartDate: "2026-01-02",
  activeDays: 2,
  dateSpanDays: 3,
  modelBreakdown: [{ model: "m</script><script>alert(1)</script>", tokens: 3000, sessions: 3, costUsd: 1.5 }],
  agentBreakdown: [{ source: "claude", label: "Claude Code", tokens: 3000, sessions: 3, costUsd: 1.5 }],
  timeline: [{ date: "2026-01-02", tokens: 3000, sessions: 3, costUsd: 1.5, durationMs: 60_000, messages: 3, toolCalls: 9 }],
  dailyAgentTokensByDate: {},
  dailyAgentCostsByDate: {},
  dailyModelCostsByDate: {},
  dailyAverageCostUsd: 0.5,
  mostExpensiveDay: null,
  topRepos: [],
  hourlyBreakdown: [],
  weekendSessionPercent: 0,
  busiestDayOfWeek: "Friday",
  busiestSingleDay: null,
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "aiw-server-"));
  const staticDir = join(dir, "site");
  await Bun.write(join(staticDir, "index.html"), "<html>landing</html>");
  await Bun.write(
    join(staticDir, "share", "index.html"),
    '<html><head><title>AI Wrapped</title><meta name="description" content="x" /><meta property="og:title" content="x" /><meta property="og:description" content="x" /><meta property="og:image" content="x" /><!--share-data--></head></html>',
  );
  await Bun.write(join(staticDir, "demo.txt"), encodeShareData(payload));
  proc = Bun.spawn(["bun", join(import.meta.dir, "index.ts")], {
    env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", DATA_DIR: join(dir, "data"), STATIC_DIR: staticDir, PUBLIC_ORIGIN: ORIGIN },
    stdout: "ignore",
    stderr: "ignore",
  });
  for (let i = 0; i < 50; i += 1) {
    try {
      if ((await fetch(`${ORIGIN}/healthz`)).ok) return;
    } catch {
      // not up yet
    }
    await Bun.sleep(100);
  }
  throw new Error("server did not start");
});

afterAll(async () => {
  proc?.kill();
  await rm(dir, { recursive: true, force: true });
});

const post = (body: unknown) =>
  fetch(`${ORIGIN}/api/share`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("creates a short link, dedupes, and serves the payload", async () => {
  const encoded = encodeShareData(payload);
  const first = await post({ payload: encoded });
  expect(first.status).toBe(201);
  const { id, url } = (await first.json()) as { id: string; url: string };
  expect(url).toBe(`${ORIGIN}/s/${id}`);

  const again = (await (await post({ payload: encoded })).json()) as { id: string };
  expect(again.id).toBe(id);

  const api = (await (await fetch(`${ORIGIN}/api/share/${id}`)).json()) as { payload: string };
  expect(api.payload).toBe(encoded);

  const html = await (await fetch(`${ORIGIN}/s/${id}`)).text();
  expect(html).toContain("2026 Wrapped");
  expect(html).toContain("window.__AIW_SHARE__=");
  expect(html).not.toContain("</script><script>alert(1)");
});

test("rejects invalid payloads and unknown ids", async () => {
  expect((await post({ payload: "not-a-payload" })).status).toBe(400);
  expect((await post("nope")).status).toBe(400);
  expect((await fetch(`${ORIGIN}/api/share/zzzzzzzz`)).status).toBe(404);
  expect((await fetch(`${ORIGIN}/s/zzzzzzzz`)).status).toBe(404);
});

test("does not serve files outside the static dir", async () => {
  const response = await fetch(`${ORIGIN}/..%2f..%2fpackage.json`);
  expect(response.status).toBe(404);
});

test("demo page inlines the sample wrapped", async () => {
  const res = await fetch(`${ORIGIN}/demo`);
  expect(res.status).toBe(200);
  const html = await res.text();
  expect(html).toContain("<title>AI Wrapped demo</title>");
  expect(html).toContain("window.__AIW_SHARE__=");
  expect(html).toContain(`${ORIGIN}/demo`);
});
