import { basename, join } from "node:path";
import type { AgentDiscoverer } from "./types";
import { dedupeCandidates, expandHome, scanGlobCandidates } from "./utils";

const resolveCodexHome = (): string => {
  const codexHome = process.env.CODEX_HOME;
  return codexHome && codexHome.trim().length > 0 ? codexHome : expandHome("~/.codex");
};

export const codexDiscoverer: AgentDiscoverer = {
  source: "codex",
  async discover() {
    const home = resolveCodexHome();
    // Codex moves older rollouts to archived_sessions (flat).
    const [live, archived] = await Promise.all([
      scanGlobCandidates(join(home, "sessions"), "????/??/??/rollout-*.jsonl", "codex"),
      scanGlobCandidates(join(home, "archived_sessions"), "rollout-*.jsonl", "codex"),
    ]);
    const names = new Set(live.map((candidate) => basename(candidate.path)));
    return dedupeCandidates([...live, ...archived.filter((candidate) => !names.has(basename(candidate.path)))]);
  },
};

export const discoverCodex = codexDiscoverer.discover;
