import { describe, expect, test } from "bun:test";
import { decodeShareData, encodeShareData, knows } from "./shareData";
import { compressedImportLink, convertInput, importLink, readImportFragment } from "./wrappedInput";

const example = async (name: string) => Bun.file(`${import.meta.dir}/../site/public/examples/${name}.json`).json();
const NOW = new Date("2026-12-05T12:00:00Z");

describe("convertInput", () => {
  test("partial ChatGPT history: unknown numbers stay unknown, never zero", async () => {
    const { payload, errors, warnings } = convertInput(await example("chatgpt-partial"), NOW);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    if (!payload) throw new Error("no payload");
    expect(payload.known).toEqual(expect.arrayContaining(["sessions", "messages"]));
    for (const metric of ["tokens", "cost", "toolCalls", "time", "streak", "activeDays", "modelTokens"] as const) {
      expect(knows(payload, metric)).toBe(false);
    }
    expect(payload.sessionUnit).toBe("conversations");
    expect(payload.totalSessions).toBe(214);
    expect(payload.totalMessages).toBe(3100);
    expect(payload.range).toBe("year:2026");
    expect(payload.dateFrom).toBe("2026-01-01");
    expect(payload.dateTo).toBe("2026-12-05");
    expect(payload.cloud?.[0]).toMatchObject({ label: "ChatGPT", tokens: 0, conversations: 214 });
    expect(payload.modelBreakdown.map((row) => row.model)).toEqual(["GPT-5", "GPT-5 Thinking"]);
    expect(payload.recap?.months).toHaveLength(12);
    expect(payload.recap?.topics?.[0]?.name).toBe("Product strategy");
    expect(payload.recap?.archetype?.name).toBe("The Builder-Strategist");
    expect(payload.notes?.stories.intro?.title).toBe("A year of thinking out loud");
    expect(payload.prompts).toBeUndefined();
  });

  test("full data with Russian text keeps every number and the language", async () => {
    const { payload, errors } = convertInput(await example("full"), NOW);
    expect(errors).toEqual([]);
    if (!payload) throw new Error("no payload");
    expect(payload.notes?.lang).toBe("ru");
    expect(payload.notes?.stories.intro?.title).toBe("Год, когда код писал себя сам");
    expect(payload.totalTokens).toBe(836_800_000);
    expect(payload.prompts).toEqual({ count: 9400, words: 1_200_000, longest: 2860 });
    expect(payload.agentBreakdown.map((row) => row.source)).toEqual(["claude", "codex"]);
    expect(payload.cloud?.[0]).toMatchObject({ label: "Claude.ai", estimated: true });
    expect(knows(payload, "modelTokens")).toBe(true);
    expect(knows(payload, "weekdays")).toBe(true);
    expect(payload.timeline[0]?.date).toBe("2026-11-29");
    expect(payload.busiestSingleDay).toEqual({ date: "2026-12-03", tokens: 11_000_000 });
    expect(payload.recap?.topics?.[0]?.name).toBe("Рефакторинг");
    // Survives the share link round trip.
    expect(decodeShareData(encodeShareData(payload))?.recap?.archetype?.name).toBe("Ночной архитектор");
  });

  test("qualitative only: topics alone make a wrapped", () => {
    const { payload, errors } = convertInput({ topics: [{ name: "Cooking" }] }, NOW);
    expect(errors).toEqual([]);
    expect(payload?.known).toEqual([]);
    expect(payload?.recap?.topics).toEqual([{ name: "Cooking" }]);
  });

  test("rejects what can't become a wrapped", () => {
    expect(convertInput("nope").errors.length).toBe(1);
    expect(convertInput([]).errors.length).toBe(1);
    expect(convertInput({ aiw: 2 }).errors[0]).toContain("version");
    expect(convertInput({ title: "Only a title" }, NOW).errors[0]).toContain("Nothing to show");
  });

  test("bad fields are dropped with a warning, not turned into zeros", () => {
    const { payload, warnings } = convertInput(
      {
        usage: { conversations: -5, messages: "lots", tokens: 1000 },
        models: [{ name: "GPT-5" }, { name: "o4", share: 20 }],
        activity: { daily: [{ date: "yesterday", messages: 3 }] },
        slides: { nope: "x" },
      },
      NOW,
    );
    expect(knows(payload ?? {}, "sessions")).toBe(false);
    expect(knows(payload ?? {}, "messages")).toBe(false);
    expect(payload?.totalTokens).toBe(1000);
    expect(payload?.modelBreakdown.map((row) => row.model)).toEqual(["o4"]);
    expect(warnings.join("\n")).toContain("models[0] (GPT-5)");
    expect(warnings.join("\n")).toContain("activity.daily[0]");
    expect(warnings.join("\n")).toContain("slides.nope");
  });

  test("text is cleaned: control characters, markup stays inert text, long text is cut", () => {
    const { payload } = convertInput(
      { insights: ["<script>alert(1)</script>\u0007 hi"], topics: [{ name: "x".repeat(500) }] },
      NOW,
    );
    expect(payload?.recap?.insights?.[0]).toBe("<script>alert(1)</script> hi");
    expect(payload?.recap?.topics?.[0]?.name.length).toBeLessThanOrEqual(48);
  });
});

describe("import links", () => {
  const input = { aiw: 1, title: "Привет 👋", topics: [{ name: "Тесты & «кавычки»" }] };

  test("#d= base64url round trip, Unicode included", async () => {
    const link = importLink(input);
    expect(link).toMatch(/^https:\/\/ai-wrapped\.com\/import#d=[A-Za-z0-9_-]+$/);
    expect(await readImportFragment(new URL(link).hash)).toEqual({ input });
  });

  test("#z= zlib round trip, and Python's zlib output reads too", async () => {
    const link = await compressedImportLink(input);
    expect(await readImportFragment(new URL(link).hash)).toEqual({ input });
    // python3 -c 'import zlib,base64,json;print(base64.urlsafe_b64encode(zlib.compress(json.dumps({"a":1}).encode())).decode().rstrip("="))'
    expect(await readImportFragment("#z=eJyrVkpUslIwrAUACeUCKQ")).toEqual({ input: { a: 1 } });
  });

  test("#json= percent-encoded JSON (for assistants without code tools)", async () => {
    const hash = `#json=${encodeURIComponent(JSON.stringify(input))}`;
    expect(await readImportFragment(hash)).toEqual({ input });
  });

  test("#json= written by hand: raw, partly encoded, with + and a stray %", async () => {
    const raw = '{"aiw":1,"topics":[{"name":"C++ and Rust"}],"insights":["100% focus"]}';
    const expected = { input: { aiw: 1, topics: [{ name: "C++ and Rust" }], insights: ["100% focus"] } };
    expect(await readImportFragment(`#json=${raw}`)).toEqual(expected);
    expect(await readImportFragment(`#json=${raw.replace(/ /g, "%20")}`)).toEqual(expected);
    expect(await readImportFragment(`#json=${encodeURIComponent(raw)}`)).toEqual(expected);
  });

  test("broken or cut-off links give a readable error; other fragments are ignored", async () => {
    expect(await readImportFragment("#d=eyJhIjo")).toHaveProperty("error");
    expect(await readImportFragment("#z=AAAA")).toHaveProperty("error");
    expect(await readImportFragment("#something-else")).toBeNull();
  });
});
