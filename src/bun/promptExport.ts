// `ai-wrapped prompts --consent`: the user's own typed prompts, printed on
// their machine for their agent to read, so it can describe their prompting
// style (the "portrait" slide). Only with the user's explicit consent; nothing
// here uploads anything. Likely secrets are masked; long prompts are cut.

import type { WrappedRange } from "../shared/buildPayload";
import { discoverAll } from "./discovery";
import { parseFile } from "./parsers";
import { promptText, promptWordCount } from "./promptWords";

export interface ExportedPrompt {
  date: string;
  agent: string;
  words: number;
  text: string;
}

const SECRET =
  /\b(?:sk-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b|[A-Za-z0-9+/_=-]{40,}/g;

/** Masks API keys, tokens and other long opaque strings. */
export const maskSecrets = (text: string): string => text.replace(SECRET, "[hidden]");

const rangeBounds = (range: WrappedRange, now = new Date()): [number, number] => {
  if (range.startsWith("year:")) {
    const year = Number(range.slice(5));
    return [Date.UTC(year, 0, 1), Date.UTC(year + 1, 0, 1)];
  }
  const days = { last7: 7, last30: 30, last90: 90, last365: 365 }[range as "last7"] ?? 365;
  return [now.getTime() - days * 86_400_000, now.getTime() + 86_400_000];
};

/** Evenly spread picks across the period (keeps the order). */
const spread = <T>(items: T[], limit: number): T[] => {
  if (items.length <= limit) return items;
  const step = items.length / limit;
  return Array.from({ length: limit }, (_, i) => items[Math.floor(i * step)] as T);
};

export const collectPrompts = async (
  range: WrappedRange,
  options: { limit?: number; maxChars?: number } = {},
): Promise<{ prompts: ExportedPrompt[]; total: number }> => {
  const [from, to] = rangeBounds(range);
  const limit = Math.max(1, Math.min(options.limit ?? 300, 5000));
  const maxChars = Math.max(80, Math.min(options.maxChars ?? 500, 4000));
  const all: Array<ExportedPrompt & { at: number }> = [];
  for (const candidate of await discoverAll()) {
    let sessions;
    try {
      sessions = await parseFile(candidate);
    } catch {
      continue;
    }
    for (const session of sessions) {
      for (const event of session.events) {
        if (event.kind !== "user" || !event.timestamp) continue;
        const at = Date.parse(event.timestamp);
        if (!(at >= from && at < to)) continue;
        // Parsers mark what the person typed (words); 0 means tool output, briefs, etc.
        const words = typeof event.words === "number" ? event.words : promptWordCount(event.text);
        if (words <= 0) continue;
        const text = promptText(event.text);
        if (!text) continue;
        const masked = maskSecrets(text);
        all.push({ at, date: event.timestamp.slice(0, 10), agent: session.source, words, text: masked.length > maxChars ? `${masked.slice(0, maxChars - 1)}…` : masked });
      }
    }
  }
  all.sort((a, b) => a.at - b.at);
  return { prompts: spread(all, limit).map(({ at: _at, ...prompt }) => prompt), total: all.length };
};
