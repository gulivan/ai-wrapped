import { expect, test } from "bun:test";
import { activeTimeFormatter, countActiveMinutes, encodeActive, markActive } from "./activeMinutes";

const utc = activeTimeFormatter("UTC");
const total = (days: Map<string, Uint8Array>) =>
  [...days.values()].reduce((sum, bits) => sum + countActiveMinutes(encodeActive(bits)), 0);

test("parallel sessions count once, sequential ones add up", () => {
  const days = new Map<string, Uint8Array>();
  markActive(days, "2026-03-01T10:00:00Z", 60 * 60_000, utc);
  markActive(days, "2026-03-01T10:30:00Z", 60 * 60_000, utc); // overlaps 30 min
  expect(total(days)).toBe(90);
  markActive(days, "2026-03-01T10:00:00Z", 60 * 60_000, utc); // same again: no change
  expect(total(days)).toBe(90);
  markActive(days, "2026-03-01T14:00:00Z", 15 * 60_000, utc);
  expect(total(days)).toBe(105);
});

test("a session across midnight lands on both days, in the user's time zone", () => {
  const days = new Map<string, Uint8Array>();
  markActive(days, "2026-03-01T23:30:00Z", 60 * 60_000, utc);
  expect([...days.keys()].sort()).toEqual(["2026-03-01", "2026-03-02"]);
  expect(total(days)).toBe(60);
  const tokyo = new Map<string, Uint8Array>();
  markActive(tokyo, "2026-03-01T23:30:00Z", 10 * 60_000, activeTimeFormatter("Asia/Tokyo"));
  expect([...tokyo.keys()]).toEqual(["2026-03-02"]);
});
