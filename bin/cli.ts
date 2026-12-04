#!/usr/bin/env bun

import { dirname, join } from "node:path";

const PKG_ROOT = join(dirname(Bun.main), "..");
const HOME = Bun.env.HOME || Bun.env.USERPROFILE || "";
const CACHE_DIR = `${HOME}/.ai-wrapped/app`;
const VERSION_FILE = `${CACHE_DIR}/version.json`;

interface CachedBuild {
  version: string;
  platform: string;
  arch: string;
  builtAt: string;
}

async function readCachedBuild(): Promise<CachedBuild | null> {
  const file = Bun.file(VERSION_FILE);
  if (!(await file.exists())) return null;
  try {
    return (await file.json()) as CachedBuild;
  } catch {
    return null;
  }
}

async function getPackageVersion(): Promise<string> {
  const pkg = await Bun.file(join(PKG_ROOT, "package.json")).json();
  return pkg.version;
}

async function ensureRuntimeBuildDependencies(): Promise<void> {
  const electrobunPkg = Bun.file(
    join(PKG_ROOT, "node_modules", "electrobun", "package.json"),
  );
  if (await electrobunPkg.exists()) return;

  // bunx extracts ai-wrapped without node_modules, but electrobun expects
  // ./node_modules/electrobun relative to the app root when building.
  console.log("  Installing build dependencies...\n");
  const proc = Bun.spawn([process.execPath, "install", "--production"], {
    cwd: PKG_ROOT,
    stdout: "inherit",
    stderr: "inherit",
    env: { ...process.env },
  });

  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    throw new Error(`Dependency install failed with exit code ${exitCode}`);
  }
}

async function buildApp(): Promise<string> {
  const platform = process.platform;
  const arch = process.arch;

  // Electrobun build needs to run from the package root
  console.log("  Building app (first run only)...\n");
  await ensureRuntimeBuildDependencies();

  // Run electrobun build from the package directory
  const proc = Bun.spawn(["bunx", "electrobun", "build"], {
    cwd: PKG_ROOT,
    stdout: "inherit",
    stderr: "inherit",
    env: { ...process.env },
  });

  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    throw new Error(`Build failed with exit code ${exitCode}`);
  }

  // Electrobun outputs to build/dev-{platform}-{arch}/. The bundle name inside
  // changed between major versions ("AI Wrapped-dev.app" vs "AIWrapped-dev"),
  // so locate it instead of hardcoding.
  const platformLabel =
    platform === "darwin" ? "macos" : platform === "win32" ? "win" : "linux";
  const buildDir = join(PKG_ROOT, "build", `dev-${platformLabel}-${arch}`);

  if (platform === "darwin") {
    const appPath = await findFirst(buildDir, (name) => name.endsWith(".app"), 2);
    if (!appPath || !(await Bun.file(join(appPath, "Contents", "Info.plist")).exists())) {
      throw new Error(`Build completed but no .app bundle was found in ${buildDir}.`);
    }
    return appPath;
  }

  // Linux/Windows: return the build directory
  return buildDir;
}

async function findFirst(
  dir: string,
  match: (name: string) => boolean,
  depth: number,
): Promise<string | null> {
  const { readdir } = await import("node:fs/promises");
  let entries: Array<{ name: string; isDirectory(): boolean }>;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (match(entry.name)) return join(dir, entry.name);
  }
  if (depth <= 0) return null;
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.endsWith(".app")) continue;
    const found = await findFirst(join(dir, entry.name), match, depth - 1);
    if (found) return found;
  }
  return null;
}

async function installToCache(builtPath: string): Promise<void> {
  const platform = process.platform;

  await Bun.$`mkdir -p ${CACHE_DIR}`.quiet();

  if (platform === "darwin") {
    // Copy .app bundle to cache
    await Bun.$`rm -rf ${CACHE_DIR}/"AI Wrapped.app"`.quiet();
    await Bun.$`cp -R ${builtPath} ${CACHE_DIR}/"AI Wrapped.app"`.quiet();
  } else {
    // Copy all files for linux/windows
    await Bun.$`rm -rf ${CACHE_DIR}/app-files`.quiet();
    await Bun.$`cp -R ${builtPath} ${CACHE_DIR}/app-files`.quiet();
  }
}

async function launch(): Promise<void> {
  const platform = process.platform;

  if (platform === "darwin") {
    const appPath = `${CACHE_DIR}/AI Wrapped.app`;
    const plist = Bun.file(`${appPath}/Contents/Info.plist`);
    if (!(await plist.exists())) {
      throw new Error(
        `App not found at ${appPath}. Try running with --rebuild.`,
      );
    }
    console.log("  Launching AI Wrapped...");
    await Bun.$`open ${appPath}`.quiet();
  } else if (platform === "linux") {
    const launcher = await findFirst(`${CACHE_DIR}/app-files`, (name) => name === "launcher", 3);
    if (!launcher) {
      throw new Error("App launcher not found. Try running with --rebuild.");
    }
    console.log("  Launching AI Wrapped...");
    Bun.spawn([launcher], {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    }).unref();
  } else if (platform === "win32") {
    const exe =
      (await findFirst(`${CACHE_DIR}/app-files`, (name) => name.toLowerCase() === "launcher.exe", 3)) ??
      (await findFirst(`${CACHE_DIR}/app-files`, (name) => name.toLowerCase().endsWith(".exe") && !name.toLowerCase().includes("helper"), 3));
    if (!exe) {
      throw new Error("App executable not found. Try running with --rebuild.");
    }
    console.log("  Launching AI Wrapped...");
    Bun.spawn(["cmd", "/c", "start", "", exe], { stdout: "ignore", stderr: "ignore" });
  }
}

/* ---------------- headless commands (for agents) ---------------- */

const flag = (name: string): string | undefined => {
  const args = process.argv.slice(2);
  const index = args.findIndex((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`));
  if (index === -1) return undefined;
  const arg = args[index];
  if (arg.includes("=")) return arg.slice(arg.indexOf("=") + 1);
  const next = args[index + 1];
  return next && !next.startsWith("--") ? next : "";
};
const has = (name: string) => process.argv.slice(2).includes(`--${name}`);

const SKILL_DIR = join(PKG_ROOT, "skills", "ai-wrapped");

async function runHeadless(command: string): Promise<boolean> {
  if (command === "stats" || command === "share" || command === "view") {
    const headless = await import("../src/bun/headless");
    const range = headless.parseRange(flag("range") || undefined);
    const repos = !has("no-repos");
    const payload = await headless.loadPayload(range, { scan: !has("no-scan") });
    // Repository names are hidden (replaced by codes) unless --show-repos; --no-repos drops them.
    const { hideRepoNames } = await import("../src/shared/shareData");
    const shared = !repos ? { ...payload, topRepos: [] } : has("show-repos") ? payload : hideRepoNames(payload);

    if (command === "stats") {
      const out = flag("out");
      if (out) await Bun.write(out, JSON.stringify(shared));
      console.log(JSON.stringify(headless.digest(shared, { repos }), null, 2));
      return true;
    }

    const notes = await headless.readNotes(flag("notes") || undefined, flag("author") || undefined);
    const withNotes = notes ? { ...shared, notes } : shared;
    if (command === "view") {
      // Private view: nothing is uploaded; the data stays in the link's #fragment.
      const url = headless.privateLink(withNotes);
      console.log(url);
      if (!has("no-open")) {
        const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
        try {
          Bun.spawn([opener, url], { stdout: "ignore", stderr: "ignore" });
        } catch {
          // No browser here; the link is printed above.
        }
      }
      return true;
    }
    if (has("dry-run")) {
      console.log(JSON.stringify({ notes: withNotes.notes ?? null, stories: headless.storiesFor(withNotes) }, null, 2));
      return true;
    }
    const result = await headless.publish(withNotes);
    if (result.note) console.error(`  ${result.note}`);
    console.log(result.url);
    return true;
  }

  if (command === "skill") {
    const sub = process.argv[3];
    const skillFile = join(SKILL_DIR, "SKILL.md");
    if (sub === "install") {
      const home = HOME;
      const targets = (flag("dir") ? [flag("dir") as string] : [
        `${home}/.claude/skills`,
        `${home}/.codex/skills`,
        `${home}/.agents/skills`,
      ]);
      for (const base of targets) {
        const dest = join(base, "ai-wrapped");
        await Bun.$`mkdir -p ${dest}`.quiet();
        await Bun.write(join(dest, "SKILL.md"), Bun.file(skillFile));
        console.log(`  Installed ${join(dest, "SKILL.md")}`);
      }
      return true;
    }
    console.log(await Bun.file(skillFile).text());
    return true;
  }

  return false;
}

async function main() {
  const platform = process.platform;
  const command = process.argv[2];
  if (command && !command.startsWith("-")) {
    if (await runHeadless(command)) return;
    throw new Error(`Unknown command "${command}". Run ai-wrapped --help.`);
  }
  const arch = process.arch;

  console.log("");
  console.log("  \x1b[1mAI Wrapped\x1b[0m");
  console.log("  Your year in AI\n");

  // --help
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log("  Usage: ai-wrapped [command] [options]\n");
    console.log("  Commands:");
    console.log("    (none)                 Open the desktop app");
    console.log("    stats [--range R]      Print a JSON summary (R: 2026, last7, last30, last90, last365)");
    console.log("          [--out file]     Also write the full wrapped data to a file");
    console.log("    view [--range R] [--notes file|-] [--no-open]");
    console.log("                           Open your wrapped privately (nothing is uploaded)");
    console.log("    share [--range R] [--notes file|-] [--author name] [--show-repos|--no-repos] [--dry-run]");
    console.log("                           Publish a share link, optionally with your agent's notes");
    console.log("    skill [install]        Print or install the agent skill (SKILL.md)");
    console.log("  Common: --no-scan (use cached stats), --show-repos (show repository names; hidden by default), --no-repos (leave repositories out)\n");
    console.log("  Options:");
    console.log("    --version, -v   Show installed version");
    console.log("    --rebuild       Force rebuild the app");
    console.log("    --uninstall     Remove cached app");
    console.log("    --help, -h      Show this help");
    return;
  }

  // --version
  if (process.argv.includes("--version") || process.argv.includes("-v")) {
    const cached = await readCachedBuild();
    const pkgVersion = await getPackageVersion();
    console.log(`  Package: v${pkgVersion}`);
    console.log(
      cached
        ? `  Installed: v${cached.version} (${cached.platform}/${cached.arch})`
        : "  Not built yet",
    );
    return;
  }

  // --uninstall
  if (process.argv.includes("--uninstall")) {
    console.log("  Removing ~/.ai-wrapped...");
    if (platform === "win32") {
      await Bun.$`powershell -Command "Remove-Item -Recurse -Force '${HOME}/.ai-wrapped' -ErrorAction SilentlyContinue"`.quiet();
    } else {
      await Bun.$`rm -rf ${HOME}/.ai-wrapped`.quiet();
    }
    console.log("  Done.");
    return;
  }

  const forceRebuild = process.argv.includes("--rebuild");

  // Check if we need to build
  const pkgVersion = await getPackageVersion();
  const cached = await readCachedBuild();
  const platformLabel =
    platform === "darwin" ? "macos" : platform === "win32" ? "win" : "linux";
  const needsBuild =
    forceRebuild ||
    !cached ||
    cached.version !== pkgVersion ||
    cached.platform !== platformLabel ||
    cached.arch !== arch;

  if (needsBuild) {
    if (cached && !forceRebuild) {
      console.log(
        `  Upgrading v${cached.version} \u2192 v${pkgVersion}`,
      );
    } else if (!forceRebuild) {
      console.log(`  First run — building v${pkgVersion}...`);
    } else {
      console.log(`  Rebuilding v${pkgVersion}...`);
    }

    const builtPath = await buildApp();
    await installToCache(builtPath);

    // Write version cache
    await Bun.write(
      VERSION_FILE,
      JSON.stringify(
        {
          version: pkgVersion,
          platform: platformLabel,
          arch,
          builtAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );

    console.log(`\n  Built and cached v${pkgVersion}\n`);
  } else {
    console.log(`  v${pkgVersion} ready\n`);
  }

  await launch();
}

main().catch((err) => {
  console.error(`\n  Error: ${(err as Error).message}`);
  process.exit(1);
});
