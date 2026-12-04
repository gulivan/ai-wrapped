import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SharePayload } from "../shared/shareData";
import { claudeRetentionDays, findLogGaps } from "./coverage";

const dirs: string[] = [];
const originalDir = Bun.env.CLAUDE_CONFIG_DIR;
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  if (originalDir === undefined) delete Bun.env.CLAUDE_CONFIG_DIR;
  else Bun.env.CLAUDE_CONFIG_DIR = originalDir;
});

const configDir = (settings?: unknown) => {
  const dir = mkdtempSync(join(tmpdir(), "aiw-claude-"));
  dirs.push(dir);
  if (settings !== undefined) writeFileSync(join(dir, "settings.json"), JSON.stringify(settings));
  Bun.env.CLAUDE_CONFIG_DIR = dir;
};

const payload = (dateFrom: string, claude = true) =>
  ({
    dateFrom,
    agentBreakdown: claude ? [{ source: "claude", label: "Claude Code", tokens: 10, sessions: 1, costUsd: 0 }] : [],
  }) as unknown as SharePayload;

const now = new Date("2026-12-04T12:00:00Z");

test("Claude Code keeps 30 days unless settings.json says otherwise", async () => {
  configDir();
  expect(await claudeRetentionDays()).toBe(30);
  configDir({ cleanupPeriodDays: 3650 });
  expect(await claudeRetentionDays()).toBe(3650);
  configDir({ cleanupPeriodDays: 0 });
  expect(await claudeRetentionDays()).toBe(30);
});

test("a year range with the default reports a gap; a short range does not", async () => {
  configDir();
  expect(await findLogGaps(payload("2026-01-01"), now)).toEqual([{ source: "claude", retentionDays: 30, since: "2026-11-04" }]);
  expect(await findLogGaps(payload("2026-11-28"), now)).toEqual([]);
  expect(await findLogGaps(payload("2026-01-01", false), now)).toEqual([]);
  configDir({ cleanupPeriodDays: 3650 });
  expect(await findLogGaps(payload("2026-01-01"), now)).toEqual([]);
});
