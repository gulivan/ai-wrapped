#!/usr/bin/env bun

import { join } from "node:path";

const PKG_ROOT = join(import.meta.dir, "..");
const HOME = Bun.env.HOME || Bun.env.USERPROFILE || "";
const LEGACY_APP_DIR = `${HOME}/.ai-wrapped/app`;
/** The built web app (vite build of src/mainview). */
const APP_DIR = join(PKG_ROOT, "dist");

async function getPackageVersion(): Promise<string> {
  const pkg = await Bun.file(join(PKG_ROOT, "package.json")).json();
  return pkg.version;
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
    const base = !repos ? { ...payload, topRepos: [] } : has("show-repos") ? payload : hideRepoNames(payload);
    const cloud = await headless.readCloud(flag("cloud") || undefined);
    const shared = cloud ? { ...base, cloud } : base;

    if (command === "stats") {
      const out = flag("out");
      if (out) await Bun.write(out, JSON.stringify(shared));
      console.log(JSON.stringify(headless.digest(shared, { repos }), null, 2));
      return true;
    }

    const { notes, recap } = await headless.readNotesFile(flag("notes") || undefined, flag("author") || undefined);
    const withNotes = { ...shared, ...(notes ? { notes } : {}), ...(recap ? { recap: { ...shared.recap, ...recap } } : {}) };
    if (command === "view") {
      // Private view: nothing is uploaded; the data stays in the link's #fragment.
      const url = headless.privateLink(withNotes);
      console.log(url);
      if (!has("no-open")) {
        const { openInBrowser } = await import("../src/bun/local");
        openInBrowser(url);
      }
      return true;
    }
    if (has("dry-run")) {
      console.log(JSON.stringify({ notes: withNotes.notes ?? null, recap: withNotes.recap ?? null, stories: headless.storiesFor(withNotes) }, null, 2));
      return true;
    }
    const days = Number(flag("expires") || 0);
    const result = await headless.publish(withNotes, Number.isInteger(days) && days > 0 ? { expiresInDays: days } : {});
    if (result.note) console.error(`  ${result.note}`);
    console.log(result.url);
    // On stderr so `share` output stays just the link.
    if (result.deleteToken) {
      const id = result.url.split("/s/")[1] ?? "";
      console.error(`  ${result.expiresAt ? `Expires ${result.expiresAt}. ` : ""}To delete it: curl -X DELETE ${new URL(result.url).origin}/api/share/${id} -H "x-delete-token: ${result.deleteToken}"`);
    }
    return true;
  }

  if (command === "prompts") {
    // The user's typed prompts, for their agent to describe their prompting
    // style. Never runs without --consent: the agent must ask first.
    if (!has("consent")) {
      console.error("  This prints your own prompts so your local agent can describe how you prompt and write better titles and notes.");
      console.error("  They stay on this machine; nothing goes to ai-wrapped.com. Agents: ask the user first (with your question tool),");
      console.error("  then run: ai-wrapped prompts --consent");
      process.exit(2);
    }
    const headless = await import("../src/bun/headless");
    const { collectPrompts } = await import("../src/bun/promptExport");
    const range = headless.parseRange(flag("range") || undefined);
    const { prompts, total } = await collectPrompts(range, {
      limit: Number(flag("limit") || 300),
      maxChars: Number(flag("max-chars") || 500),
    });
    console.error(`  ${prompts.length} of ${total} prompts (${range}), spread across the period. Secrets and keys are masked.`);
    console.error("  Read them to describe a style and write titles and notes, then forget them: quote nothing, no names or private details.");
    console.error("  They never leave this machine; only the text you write goes into the wrapped, and only if the user shares it.");
    for (const prompt of prompts) console.log(JSON.stringify(prompt));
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
  const command = process.argv[2];
  if (command && !command.startsWith("-")) {
    if (await runHeadless(command)) return;
    throw new Error(`Unknown command "${command}". Run ai-wrapped --help.`);
  }

  console.log("");
  console.log("  \x1b[1mAI Wrapped\x1b[0m");
  console.log("  Your year in AI\n");

  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log("  Usage: ai-wrapped [command] [options]\n");
    console.log("  Commands:");
    console.log("    (none)                 Open your wrapped in the browser (runs locally)");
    console.log("           [--no-open]     Only print the link");
    console.log("           [--hide-repos]  Show repository names as codes (sharing asks either way)");
    console.log("    stats [--range R]      Print a JSON summary (R: 2026, last7, last30, last90, last365)");
    console.log("          [--out file]     Also write the full wrapped data to a file");
    console.log("    view [--range R] [--notes file|-] [--no-open]");
    console.log("                           Open a private link with your agent's notes (nothing is uploaded)");
    console.log("    share [--range R] [--notes file|-] [--author name] [--show-repos|--no-repos] [--expires days] [--dry-run]");
    console.log("    prompts --consent [--range R] [--limit 300] [--max-chars 500]");
    console.log("                           Print your typed prompts (JSON lines) for your agent's portrait; only with your OK");
    console.log("                           Publish a share link, optionally with your agent's notes");
    console.log("    skill [install]        Print or install the agent skill (SKILL.md)");
    console.log("  Common: --no-scan (use cached stats), --show-repos (show repository names; hidden by default), --no-repos (leave repositories out),");
    console.log("          --cloud file (add usage from chat apps or APIs as totals; see ai-wrapped.com/agents.md)\n");
    console.log("  Options:");
    console.log("    --version, -v   Show installed version");
    console.log("    --uninstall     Remove saved stats and settings (~/.ai-wrapped)");
    console.log("    --help, -h      Show this help");
    return;
  }

  if (process.argv.includes("--version") || process.argv.includes("-v")) {
    console.log(`  v${await getPackageVersion()}`);
    return;
  }

  if (process.argv.includes("--uninstall")) {
    console.log("  Removing ~/.ai-wrapped...");
    const { rm } = await import("node:fs/promises");
    await rm(join(HOME, ".ai-wrapped"), { recursive: true, force: true });
    console.log("  Done.");
    return;
  }

  // The desktop app from older versions is no longer used.
  const { rm } = await import("node:fs/promises");
  await rm(LEGACY_APP_DIR, { recursive: true, force: true }).catch(() => undefined);

  const { runLocal } = await import("../src/bun/local");
  await runLocal({
    appDir: APP_DIR,
    open: !has("no-open"),
    scan: !has("no-scan"),
    // Locally names are shown; sharing asks whether to hide them.
    repoNames: has("hide-repos") ? "hide" : "show",
  });
}

main().catch((err) => {
  console.error(`\n  Error: ${(err as Error).message}`);
  process.exit(1);
});
