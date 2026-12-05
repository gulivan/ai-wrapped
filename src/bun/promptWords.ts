// What the user typed, as numbers only: how many prompts and how many words.
// Text is read here to count and then dropped; it is never stored or shared.

/** Blocks agents inject into "user" messages (reminders, context, command output). */
const INJECTED_BLOCK = /<([a-zA-Z][\w:-]*)(?:\s[^>]*)?>[\s\S]*?<\/\1>/g;
const NOT_A_PROMPT = /^(Caveat:|\[Request interrupted|<local-command|<command-name>|This session is being continued)/;

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "word" }) : null;

/** Words in a typed prompt (handles CJK via Intl.Segmenter); 0 if it isn't one. */
export const promptWordCount = (text: string | null | undefined): number => {
  if (!text) return 0;
  const trimmed = text.trim();
  if (!trimmed || NOT_A_PROMPT.test(trimmed)) return 0;
  const typed = trimmed.replace(INJECTED_BLOCK, " ").trim();
  if (!typed) return 0;
  if (segmenter) {
    let words = 0;
    for (const part of segmenter.segment(typed)) if (part.isWordLike) words += 1;
    return words;
  }
  return typed.split(/\s+/).filter(Boolean).length;
};

/** The typed part of a prompt (injected blocks removed), or "" when it isn't one. */
export const promptText = (text: string | null | undefined): string => {
  if (!text) return "";
  const trimmed = text.trim();
  if (!trimmed || NOT_A_PROMPT.test(trimmed)) return "";
  return trimmed.replace(INJECTED_BLOCK, " ").replace(/\s+/g, " ").trim();
};

export interface PromptStats {
  count: number;
  words: number;
  /** Longest single prompt, in words. */
  longest: number;
}

export const emptyPromptStats = (): PromptStats => ({ count: 0, words: 0, longest: 0 });

export const addPromptStats = (target: PromptStats, source: PromptStats): void => {
  target.count += source.count;
  target.words += source.words;
  target.longest = Math.max(target.longest, source.longest);
};
