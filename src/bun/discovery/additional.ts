import type { AgentDiscoverer, FileCandidate } from "./types";
import { dedupeCandidates, expandHome, scanGlobCandidates } from "./utils";

const scanMany = async (
  roots: Array<{ root: string; pattern: string }>,
  source: AgentDiscoverer["source"],
): Promise<FileCandidate[]> => {
  const results = await Promise.all(
    roots.map(({ root, pattern }) => scanGlobCandidates(expandHome(root), pattern, source, 1)),
  );
  return dedupeCandidates(results.flat());
};

export const ampDiscoverer: AgentDiscoverer = {
  source: "amp",
  discover: () => scanMany([{ root: "~/.local/share/amp", pattern: "threads/T-*.json" }], "amp"),
};

export const codebuffDiscoverer: AgentDiscoverer = {
  source: "codebuff",
  discover: () =>
    scanMany(
      ["manicode", "manicode-dev", "manicode-staging"].map((channel) => ({
        root: `~/.config/${channel}/projects`,
        pattern: "*/*/*/chat-messages.json",
      })),
      "codebuff",
    ),
};

export const gooseDiscoverer: AgentDiscoverer = {
  source: "goose",
  discover: () =>
    scanMany(
      [
        { root: "~/.local/share/goose/sessions", pattern: "sessions.db" },
        { root: "~/Library/Application Support/goose/sessions", pattern: "sessions.db" },
        { root: "~/.local/share/Block/goose/sessions", pattern: "sessions.db" },
      ],
      "goose",
    ),
};

export const hermesDiscoverer: AgentDiscoverer = {
  source: "hermes",
  discover: () => scanMany([{ root: "~/.hermes", pattern: "state.db" }], "hermes"),
};

export const kiloDiscoverer: AgentDiscoverer = {
  source: "kilo",
  discover: () => scanMany([{ root: "~/.local/share/kilo", pattern: "kilo.db" }], "kilo"),
};

export const kimiDiscoverer: AgentDiscoverer = {
  source: "kimi",
  discover: () =>
    scanMany(
      [
        { root: "~/.kimi/sessions", pattern: "*/*/wire.jsonl" },
        { root: "~/.kimi/sessions", pattern: "*/*/agents/*/wire.jsonl" },
        { root: "~/.kimi-code/sessions", pattern: "*/*/wire.jsonl" },
        { root: "~/.kimi-code/sessions", pattern: "*/*/agents/*/wire.jsonl" },
      ],
      "kimi",
    ),
};

export const openclawDiscoverer: AgentDiscoverer = {
  source: "openclaw",
  discover: () =>
    scanMany(
      ["~/.openclaw", "~/.clawdbot", "~/.moltbot", "~/.moldbot"].map((root) => ({
        root,
        pattern: "**/*.jsonl*",
      })),
      "openclaw",
    ),
};

export const piDiscoverer: AgentDiscoverer = {
  source: "pi",
  discover: () => scanMany([{ root: "~/.pi/agent/sessions", pattern: "**/*.jsonl" }], "pi"),
};

export const qwenDiscoverer: AgentDiscoverer = {
  source: "qwen",
  discover: () => scanMany([{ root: "~/.qwen/projects", pattern: "*/chats/*.jsonl" }], "qwen"),
};

export const agyDiscoverer: AgentDiscoverer = {
  source: "agy",
  discover: () =>
    scanMany(
      ["~/.gemini/antigravity-cli/brain", "~/.gemini/antigravity/brain"].map((root) => ({
        root,
        pattern: "*/.system_generated/logs/transcript_full.jsonl",
      })),
      "agy",
    ),
};

const envRoot = (name: string, fallback: string) => (Bun.env[name] ? Bun.env[name] : fallback);

/** DeepSeek Harness: the newest log generation in each session folder. */
export const deepseekDiscoverer: AgentDiscoverer = {
  source: "deepseek",
  discover: async () => {
    const root = `${envRoot("DSH_HOME", "~/.dsh")}/sessions`;
    const all = await scanMany(
      ["**/session*.jsonl", "**/session*.jsonl.zstd", "**/session*.jsonl.zst"].map((pattern) => ({ root, pattern })),
      "deepseek",
    );
    const version = (path: string) => Number(/session\.v(\d+)\./.exec(path)?.[1] ?? 0);
    const best = new Map<string, FileCandidate>();
    for (const file of all) {
      const dir = file.path.slice(0, file.path.lastIndexOf("/"));
      const current = best.get(dir);
      if (!current || version(file.path) > version(current.path)) best.set(dir, file);
    }
    return [...best.values()];
  },
};

export const grokDiscoverer: AgentDiscoverer = {
  source: "grok",
  discover: () => scanMany([{ root: `${envRoot("GROK_HOME", "~/.grok")}/sessions`, pattern: "*/*/updates.jsonl" }], "grok"),
};

export const cursorDiscoverer: AgentDiscoverer = {
  source: "cursor",
  discover: () =>
    scanMany(
      [envRoot("CURSOR_AGENT_HOME", "~/.cursor"), "~/.config/cursor"].map((root) => ({
        root: `${root}/projects`,
        pattern: "*/agent-transcripts/*/*.jsonl",
      })),
      "cursor",
    ),
};

/** ZCode (Z.ai): one SQLite database per root; ZCODE_HOME may list several roots. */
export const zcodeDiscoverer: AgentDiscoverer = {
  source: "zcode",
  discover: () => {
    const roots = (Bun.env.ZCODE_HOME ?? "").split(",").map((r) => r.trim()).filter(Boolean);
    return scanMany((roots.length > 0 ? roots : ["~/.zcode"]).map((root) => ({ root, pattern: "cli/db/db.sqlite" })), "zcode");
  },
};
