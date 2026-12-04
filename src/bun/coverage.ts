// Some agents delete old session logs, so a long range can silently show only
// the last weeks for them. Claude Code removes sessions older than
// `cleanupPeriodDays` (default 30) from its settings.json. This finds such
// gaps so the wrapped and the agent digest can say what period is covered.

import { join } from "node:path";
import type { LogGap, SharePayload } from "../shared/shareData";

const CLAUDE_DEFAULT_RETENTION_DAYS = 30;

const home = () => Bun.env.HOME ?? Bun.env.USERPROFILE ?? "";

/** Days Claude Code keeps sessions for (its settings.json, else the default). */
export const claudeRetentionDays = async (): Promise<number> => {
  const dir = Bun.env.CLAUDE_CONFIG_DIR || join(home(), ".claude");
  try {
    const settings = (await Bun.file(join(dir, "settings.json")).json()) as { cleanupPeriodDays?: unknown };
    const days = settings.cleanupPeriodDays;
    if (typeof days === "number" && Number.isFinite(days) && days >= 1) return Math.floor(days);
  } catch {
    // No settings file (or unreadable): the default applies.
  }
  return CLAUDE_DEFAULT_RETENTION_DAYS;
};

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** Agents whose logs don't reach back to the start of the range. */
export const findLogGaps = async (
  payload: SharePayload,
  now = new Date(),
  /** First day with Claude Code data we still hold (kept from deleted logs or T3's history). */
  claudeFrom?: string | null,
): Promise<LogGap[]> => {
  const gaps: LogGap[] = [];
  const usesClaude = payload.agentBreakdown.some((row) => row.source === "claude" && (row.tokens > 0 || row.sessions > 0));
  if (usesClaude) {
    const days = await claudeRetentionDays();
    const cutoff = new Date(now.getTime() - days * 86_400_000);
    const since = isoDay(cutoff);
    // Data from before the cutoff means the deleted logs were kept elsewhere.
    const kept = Boolean(claudeFrom && claudeFrom < since);
    if (since > payload.dateFrom && !kept) gaps.push({ source: "claude", retentionDays: days, since });
  }
  return gaps;
};
