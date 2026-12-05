// Builds the offline bundle: dist-site/bundle.tar.gz + dist-site/bundle.json.
// Run after `build:site` and `build:standalone` (needs dist-site/wrapped.html).

import { $ } from "bun";
import { cpSync, mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist-site");
const template = join(dist, "wrapped.html");
if (!(await Bun.file(template).exists())) throw new Error("dist-site/wrapped.html is missing: run build:standalone first");

// The release version: set by CI (AIW_VERSION), else the git tag, else npm.
const pkg = (await Bun.file(join(root, "package.json")).json()) as { version: string };
const fromTag = (await $`git -C ${root} describe --tags --abbrev=0`.nothrow().quiet().text()).trim().replace(/^v/, "");
const fromNpm = async () => {
  try {
    const response = await fetch("https://registry.npmjs.org/ai-wrapped/latest", { signal: AbortSignal.timeout(5000) });
    return response.ok ? ((await response.json()) as { version?: string }).version : undefined;
  } catch {
    return undefined;
  }
};
const version = process.env.AIW_VERSION?.trim() || fromTag || (await fromNpm()) || pkg.version;
const commit = (process.env.SOURCE_COMMIT || (await $`git -C ${root} rev-parse --short HEAD`.nothrow().quiet().text())).trim().slice(0, 12) || "unknown";

const stage = join(tmpdir(), `aiw-bundle-${process.pid}`);
const dir = join(stage, "ai-wrapped");
rmSync(stage, { recursive: true, force: true });
mkdirSync(join(dir, "examples"), { recursive: true });

cpSync(template, join(dir, "wrapped.html"));
cpSync(join(root, "scripts/bundle/generate.py"), join(dir, "generate.py"));
cpSync(join(root, "scripts/bundle/README.md"), join(dir, "README.md"));
cpSync(join(root, "src/site/public/schema.json"), join(dir, "schema.json"));
for (const name of ["chatgpt-partial.json", "full.json"]) cpSync(join(root, "src/site/public/examples", name), join(dir, "examples", name));
cpSync(join(root, "LICENSE"), join(dir, "LICENSE"));
cpSync(join(root, "src/wrapped/fonts/OFL.txt"), join(dir, "OFL.txt"));
cpSync(join(root, "src/wrapped/rb/LICENSE.md"), join(dir, "REACT-BITS-LICENSE.md"));

// generate.mjs: the site's own validator, one file, Node 18+ or Bun, no install.
const built = await Bun.build({ entrypoints: [join(root, "scripts/bundle/generate.ts")], target: "node", format: "esm", minify: true });
if (!built.success) throw new Error(built.logs.map(String).join("\n"));
await Bun.write(join(dir, "generate.mjs"), `#!/usr/bin/env node\n${await built.outputs[0]!.text()}`);
await Bun.write(join(dir, "VERSION"), `${version} (${commit})\n`);

const archive = join(dist, "bundle.tar.gz");
await $`tar -czf ${archive} -C ${stage} ai-wrapped`;
rmSync(stage, { recursive: true, force: true });

const bytes = await Bun.file(archive).bytes();
const sha256 = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
const info = {
  name: "ai-wrapped-offline",
  version,
  commit,
  url: "https://ai-wrapped.com/bundle.tar.gz",
  size: statSync(archive).size,
  sha256,
  builtAt: new Date().toISOString(),
  run: "tar -xzf bundle.tar.gz && python3 ai-wrapped/generate.py wrapped.json",
  files: ["wrapped.html", "generate.py", "generate.mjs", "schema.json", "examples/", "README.md", "VERSION", "LICENSE", "OFL.txt", "REACT-BITS-LICENSE.md"],
};
await Bun.write(join(dist, "bundle.json"), `${JSON.stringify(info, null, 2)}\n`);
console.log(`bundle.tar.gz ${Math.round(info.size / 1024)} KB sha256 ${sha256.slice(0, 16)}…`);
