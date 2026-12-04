import { expect, test } from "bun:test";
import { EMPTY_TOKEN_USAGE, SESSION_SOURCES, type DailyAggregate, type DashboardSummary } from "./schema";
import { buildSharePayload, codingStatus, isWrappedRange, modelKeys, resolveDateRange } from "./buildPayload";
import { decodeShareData, encodeShareData, hideRepoNames, maskRepoName, sanitizeCloud, sanitizeNotes } from "./shareData";

const tokens = (input: number) => ({ ...EMPTY_TOKEN_USAGE, inputTokens: input });

const row = (date: string, sessions: number, input: number, cost: number): DailyAggregate => ({
  date,
  source: "all",
  model: "all",
  sessionCount: sessions,
  messageCount: sessions * 2,
  toolCallCount: sessions * 3,
  tokens: tokens(input),
  costUsd: cost,
  totalDurationMs: sessions * 60_000,
});

const summary = (): DashboardSummary => {
  const byAgent = Object.fromEntries(
    SESSION_SOURCES.map((s) => [s, { sessions: 0, events: 0, tokens: { ...EMPTY_TOKEN_USAGE }, costUsd: 0 }]),
  ) as DashboardSummary["byAgent"];
  byAgent.claude = { sessions: 3, events: 6, tokens: tokens(3000), costUsd: 3 };
  return {
    totals: { sessions: 3, events: 15, messages: 6, toolCalls: 9, tokens: tokens(3000), costUsd: 3, durationMs: 180_000 },
    byAgent,
    byModel: [
      { model: "a", sessions: 1, tokens: tokens(1000), costUsd: 1 },
      { model: "b", sessions: 2, tokens: tokens(2000), costUsd: 2 },
      { model: "a", sessions: 1, tokens: tokens(1000), costUsd: 1 },
      { model: " ", sessions: 0, tokens: tokens(0), costUsd: 0 },
    ],
    topRepos: [],
    hourlyBreakdown: [],
  } as unknown as DashboardSummary;
};

test("builds totals, streak and weekday stats", () => {
  const payload = buildSharePayload({
    range: "year:2026",
    dateFrom: "2026-01-01",
    dateTo: "2026-01-04",
    summary: summary(),
    timeline: [row("2026-01-03", 2, 2000, 2), row("2026-01-04", 1, 1000, 1)],
    timelineBySource: [{ source: "claude", rows: [row("2026-01-03", 2, 2000, 2)] }],
    timelineByModel: [{ model: "b", rows: [row("2026-01-03", 2, 2000, 2)] }],
  });
  expect(payload.totalTokens).toBe(3000);
  expect(payload.activeDays).toBe(2);
  expect(payload.dateSpanDays).toBe(4);
  expect(payload.currentStreakDays).toBe(2);
  expect(payload.currentStreakStartDate).toBe("2026-01-03");
  expect(payload.weekendSessionPercent).toBe(100); // Jan 3-4 2026 is a weekend
  expect(payload.busiestSingleDay).toEqual({ date: "2026-01-03", tokens: 2000 });
  expect(payload.modelBreakdown[0]?.model).toBe("b");
  expect(payload.agentBreakdown.map((a) => a.source)).toEqual(["claude"]);
  expect(payload.dailyAgentCostsByDate["2026-01-03"]?.claude).toBe(2);
  expect(payload.dailyModelCostsByDate["2026-01-03"]?.b).toBe(2);
});

test("model keys are unique and non-empty", () => {
  expect(modelKeys(summary().byModel)).toEqual(["a", "b"]);
});

test("date ranges", () => {
  const now = new Date("2026-06-15T12:00:00");
  expect(resolveDateRange("year:2025", now)).toEqual({ dateFrom: "2025-01-01", dateTo: "2025-12-31" });
  expect(resolveDateRange("year:2026", now).dateFrom).toBe("2026-01-01");
  expect(isWrappedRange("last7")).toBe(true);
  expect(isWrappedRange("year:20x6")).toBe(false);
});

test("coding status by peak hour", () => {
  expect(codingStatus(23).label).toBe("Night Owl");
  expect(codingStatus(6).label).toBe("Early Bird");
  expect(codingStatus(14).label).toBe("Afternoon Builder");
});

test("notes are sanitised and survive encoding", () => {
  const long = "x".repeat(500);
  const notes = sanitizeNotes({ author: "  Codex\n", stories: { intro: `hi\u0000 there  ${long}`, bogus: "no", time: "" } });
  expect(notes?.author).toBe("Codex");
  expect(Object.keys(notes?.stories ?? {})).toEqual(["intro"]);
  expect(notes?.stories.intro?.note?.length).toBe(320);
  expect(sanitizeNotes({ author: "", stories: { intro: "x" } })).toBeUndefined();

  const payload = buildSharePayload({
    range: "last7",
    dateFrom: "2026-01-01",
    dateTo: "2026-01-04",
    summary: summary(),
    timeline: [],
    timelineBySource: [],
    timelineByModel: [],
  });
  const decoded = decodeShareData(encodeShareData({ ...payload, notes: { author: "A", stories: { outro: { note: "bye" } } } }));
  expect(decoded?.notes).toEqual({ author: "A", stories: { outro: { note: "bye" } } });
  // Unvalidated notes from a crafted link are cleaned on decode.
  const crafted = decodeShareData(encodeShareData({ ...payload, notes: { author: "A", stories: { intro: 5 } } as never }));
  expect(crafted?.notes).toBeUndefined();
});

test("story specs: title, subtitle and looks from an allow-list", () => {
  const notes = sanitizeNotes({
    author: "Claude",
    stories: {
      intro: { title: "t".repeat(200), subtitle: "You did great", background: "strands", numbers: "split-flap", note: "hi" },
      time: { background: "https://evil.example/x.js", numbers: "explode" },
      cost: "plain string still works",
    },
  });
  expect(notes?.stories.intro?.title?.length).toBe(64);
  expect(notes?.stories.intro?.background).toBe("strands");
  expect(notes?.stories.intro?.numbers).toBe("split-flap");
  expect(notes?.stories.time).toBeUndefined();
  expect(notes?.stories.cost).toEqual({ note: "plain string still works" });
});

test("repository names are hidden as stable codes", () => {
  const payload = buildSharePayload({
    range: "last7",
    dateFrom: "2026-01-01",
    dateTo: "2026-01-04",
    summary: summary(),
    timeline: [],
    timelineBySource: [],
    timelineByModel: [],
  });
  const withRepos = { ...payload, topRepos: [{ repo: "secret-project", sessions: 3, tokens: 10, costUsd: 1, durationMs: 5 }] };
  const hidden = hideRepoNames(withRepos);
  expect(hidden.reposMasked).toBe(true);
  expect(hidden.topRepos[0].repo).toMatch(/^[0-9a-f]{4}-[0-9a-f]{4}$/);
  expect(hidden.topRepos[0].repo).toBe(maskRepoName("secret-project"));
  expect(hidden.topRepos[0].sessions).toBe(3);
  expect(hideRepoNames(hidden)).toBe(hidden);
  expect(decodeShareData(encodeShareData(hidden))?.reposMasked).toBe(true);
});

test("cloud usage is reduced to clean totals", () => {
  const cloud = sanitizeCloud({
    sources: [
      { label: "claude.ai", kind: "chat", tokens: 1_234_567.8, conversations: 340, estimated: true, text: "secret prompt" },
      { label: "OpenAI API", kind: "api", tokens: 900, costUsd: 12.345 },
      { label: "", tokens: 5 },
      { label: "bad", tokens: -1 },
      { label: "nan", tokens: Number.NaN },
    ],
  });
  expect(cloud).toEqual([
    { label: "claude.ai", kind: "chat", tokens: 1_234_568, conversations: 340, estimated: true },
    { label: "OpenAI API", kind: "api", tokens: 900, costUsd: 12.35 },
  ]);
  expect(sanitizeCloud({ sources: [] })).toBeUndefined();
  const payload = buildSharePayload({
    range: "last7",
    dateFrom: "2026-01-01",
    dateTo: "2026-01-04",
    summary: summary(),
    timeline: [],
    timelineBySource: [],
    timelineByModel: [],
  });
  const decoded = decodeShareData(encodeShareData({ ...payload, cloud: [{ label: "ChatGPT", kind: "chat", tokens: 10 }] }));
  expect(decoded?.cloud).toEqual([{ label: "ChatGPT", kind: "chat", tokens: 10 }]);
});
