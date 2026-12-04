#!/usr/bin/env node
// Entry point for `npx ai-wrapped` / `bunx ai-wrapped`. The CLI itself runs on
// Bun (bun:sqlite, Bun.serve, zstd), so this small Node script finds Bun:
//   1. already running under Bun -> run the CLI in-process
//   2. `bun` on PATH             -> run the CLI with it
//   3. otherwise                 -> `npx -y bun` (downloaded once, then cached)
import { spawn, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const cli = join(dirname(fileURLToPath(import.meta.url)), "cli.ts");
const args = process.argv.slice(2);
const isWindows = process.platform === "win32";

if (typeof globalThis.Bun !== "undefined") {
  await import(pathToFileURL(cli).href);
} else {
  const run = (command, commandArgs) =>
    new Promise((resolve) => {
      const child = spawn(command, commandArgs, { stdio: "inherit", shell: isWindows });
      // Ctrl+C reaches the child directly; the launcher just waits for it.
      const ignore = () => undefined;
      process.on("SIGINT", ignore);
      process.on("SIGTERM", ignore);
      child.on("error", () => resolve(127));
      child.on("exit", (code, signal) => resolve(signal ? 130 : (code ?? 0)));
    });

  const hasBun = spawnSync("bun", ["--version"], { stdio: "ignore", shell: isWindows }).status === 0;
  let code;
  if (hasBun) {
    code = await run("bun", [cli, ...args]);
  } else {
    console.error("\n  AI Wrapped runs on Bun, which isn't installed. Fetching it for this run (one-time download)…\n");
    code = await run("npx", ["-y", "bun@^1.3", cli, ...args]);
    if (code === 127) {
      console.error("\n  Couldn't start Bun. Install it once and try again:");
      console.error(
        isWindows
          ? '    powershell -c "irm bun.sh/install.ps1 | iex"'
          : "    curl -fsSL https://bun.sh/install | bash",
      );
      console.error("  then run: npx ai-wrapped@latest\n");
    }
  }
  process.exit(code);
}
