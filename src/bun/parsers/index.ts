import type { SessionSource } from "../../shared/schema";
import type { FileCandidate } from "../discovery";
import {
  parseAmp,
  parseCodebuff,
  parseGoose,
  parseHermes,
  parseKilo,
  parseKimi,
  parseOpenclaw,
  parsePi,
  parseQwen,
  parseAgy,
  parseCursor,
  parseDeepseek,
  parseGrok,
  parseZcode,
} from "./additional";
import { claudeParser } from "./claude";
import { codexParser } from "./codex";
import { parseCopilot } from "./copilot";
import { parseDroid } from "./droid";
import { parseGemini } from "./gemini";
import { parseGeneric } from "./generic";
import { parseOpencode } from "./opencode";
import type { RawParsedSession, SessionParser } from "./types";

type FileParser = (candidate: FileCandidate) => Promise<RawParsedSession | RawParsedSession[] | null>;

const PARSERS: Record<SessionSource, FileParser> = {
  claude: claudeParser.parse,
  codex: codexParser.parse,
  gemini: parseGemini,
  opencode: parseOpencode,
  droid: parseDroid,
  copilot: parseCopilot,
  amp: parseAmp,
  codebuff: parseCodebuff,
  goose: parseGoose,
  hermes: parseHermes,
  kilo: parseKilo,
  kimi: parseKimi,
  openclaw: parseOpenclaw,
  pi: parsePi,
  qwen: parseQwen,
  agy: parseAgy,
  deepseek: parseDeepseek,
  grok: parseGrok,
  cursor: parseCursor,
  zcode: parseZcode,
};

/** Sources read as numbers only: never fall back to the generic parser, which keeps message text. */
const NO_TEXT_FALLBACK = new Set<SessionSource>(["deepseek", "grok", "cursor", "agy", "zcode"]);

export const parseFile = async (candidate: FileCandidate): Promise<RawParsedSession[]> => {
  try {
    const parser = PARSERS[candidate.source];
    const parsed = await parser(candidate);
    if (parsed) return Array.isArray(parsed) ? parsed : [parsed];
    if (NO_TEXT_FALLBACK.has(candidate.source)) return [];
    const generic = await parseGeneric(candidate, candidate.source);
    return generic ? [generic] : [];
  } catch (error) {
    console.error(`[parse] Failed ${candidate.source} ${candidate.path}`, error instanceof Error ? error.message : "parse error");
    if (NO_TEXT_FALLBACK.has(candidate.source)) return [];
    try {
      const generic = await parseGeneric(candidate, candidate.source);
      return generic ? [generic] : [];
    } catch {
      return [];
    }
  }
};

export type { RawParsedSession } from "./types";
