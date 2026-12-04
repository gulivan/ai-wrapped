import { realpathSync } from "node:fs";
import type { AgentDiscoverer } from "./types";
import { dedupeCandidates, expandHome, scanGlobCandidates } from "./utils";

/**
 * Claude Code keeps sessions in <config dir>/projects: ~/.claude by default,
 * ~/.config/claude on newer installs, or $CLAUDE_CONFIG_DIR (comma-separated
 * lists are allowed).
 */
const claudeRoots = (): string[] => {
  const fromEnv = (Bun.env.CLAUDE_CONFIG_DIR ?? "")
    .split(",")
    .map((dir) => dir.trim())
    .filter(Boolean)
    .map((dir) => `${expandHome(dir).replace(/[\\/]+$/, "")}/projects`);
  // The same folder can be reached twice (a symlinked ~/.claude); read it once.
  const real = (dir: string) => {
    try {
      return realpathSync(dir);
    } catch {
      return dir;
    }
  };
  return [...new Set([...fromEnv, expandHome("~/.claude/projects"), expandHome("~/.config/claude/projects")].map(real))];
};

export const claudeDiscoverer: AgentDiscoverer = {
  source: "claude",
  async discover() {
    const found = await Promise.all(
      claudeRoots().flatMap((root) => [
        scanGlobCandidates(root, "*/*.jsonl", "claude", 100),
        scanGlobCandidates(root, "*/*/subagents/agent-*.jsonl", "claude", 100),
      ]),
    );
    return dedupeCandidates(found.flat());
  },
};

export const discoverClaude = claudeDiscoverer.discover;
