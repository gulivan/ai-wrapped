import { expect, test } from "bun:test";
import { cardStyle, CARD_COLORS } from "./cardStyle";
import { convertInput } from "./wrappedInput";

const NOW = new Date("2026-12-05T12:00:00Z");

test("portrait: kept, cleaned and limited", () => {
  const { payload } = convertInput(
    {
      topics: [{ name: "x" }],
      portrait: {
        name: "The Patient Architect",
        style: "Short asks.",
        traits: [1, 2, 3, 4, 5, 6].map((i) => ({ name: `T${i}`, score: i * 30 })),
        mood: "sleepy",
        basis: "prompts",
      },
    },
    NOW,
  );
  const portrait = payload?.recap?.portrait;
  expect(portrait?.name).toBe("The Patient Architect");
  expect(portrait?.traits).toHaveLength(5);
  expect(portrait?.traits?.at(-1)?.score).toBe(100); // 150 is capped
  expect(portrait?.mood).toBeUndefined(); // unknown mood dropped
  expect(portrait?.basis).toBe("prompts");
});

test("a portrait alone makes a wrapped", () => {
  const { payload, errors } = convertInput({ portrait: { name: "Night Thinker", mood: "curious" } }, NOW);
  expect(errors).toEqual([]);
  expect(payload?.recap?.portrait?.mood).toBe("curious");
});

test("card look follows the results", () => {
  const night = convertInput({ usage: { tokens: 2e9 }, topics: [{ name: "x" }] }, NOW).payload!;
  // No hours or portrait: the default look; rarity from tokens.
  expect(cardStyle(night)).toMatchObject({ type: "builder", rarity: 4, name: null });
  const intense = convertInput({ usage: { messages: 300 }, portrait: { name: "Fire Starter", mood: "intense" } }, NOW).payload!;
  expect(cardStyle(intense)).toEqual({ type: "intense", colors: CARD_COLORS.intense, rarity: 2, name: "Fire Starter" });
});

test("logs: the coding rhythm picks the card when there's no portrait", () => {
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, label: "", sessions: 1, tokens: hour === 1 ? 900 : 10, costUsd: 0, durationMs: 0, byAgent: [] }));
  const payload = { ...convertInput({ topics: [{ name: "x" }] }, NOW).payload!, known: undefined, hourlyBreakdown: hourly, totalTokens: 50 };
  expect(cardStyle(payload).type).toBe("nightOwl");
});

test("chat apps are compared only by a measure they all have", async () => {
  const { cloudUnit, rankCloud } = await import("./shareData");
  const mixed = [
    { label: "ChatGPT", kind: "chat" as const, tokens: 0, messages: 3100, conversations: 214 },
    { label: "Claude.ai", kind: "chat" as const, tokens: 0, conversations: 400 },
  ];
  expect(cloudUnit(mixed)).toBe("conversations");
  expect(rankCloud(mixed).map(({ row, part }) => [row.label, Math.round((part ?? 0) * 100)])).toEqual([
    ["Claude.ai", 65],
    ["ChatGPT", 35],
  ]);
  const none = [
    { label: "A", kind: "chat" as const, tokens: 0, messages: 5 },
    { label: "B", kind: "chat" as const, tokens: 0, conversations: 9 },
  ];
  expect(cloudUnit(none)).toBeNull();
  expect(rankCloud(none).map(({ row, part }) => [row.label, part])).toEqual([["A", null], ["B", null]]);
});
