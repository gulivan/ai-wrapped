// AI Wrapped, offline (Node 18+ or Bun, no install): wrapped JSON -> one HTML file.
//
//   node generate.mjs wrapped.json [-o ai-wrapped.html]
//   node generate.mjs wrapped.json --check      (validate only; prints warnings)
//   node generate.mjs wrapped.json --link       (ai-wrapped.com/import link)
//
// Built into generate.mjs with the same validator the site uses.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { convertInput } from "../../src/shared/wrappedInput";
import { fillTemplate } from "../../src/site/import/standalone";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const file = args.find((arg, i) => (arg === "-" || !arg.startsWith("-")) && args[i - 1] !== "-o");
if (!file) {
  console.error("usage: node generate.mjs wrapped.json [-o out.html] [--check] [--link]");
  process.exit(2);
}

let data: unknown;
try {
  data = JSON.parse(readFileSync(file === "-" ? 0 : file, "utf8"));
} catch (error) {
  console.error(`Couldn't read the JSON: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const result = convertInput(data);
for (const warning of result.warnings) console.error(`warning: ${warning}`);
if (!result.payload) {
  for (const error of result.errors) console.error(`error: ${error}`);
  process.exit(1);
}
const stories = (result.payload.known?.length ?? 0) + Object.keys(result.payload.recap ?? {}).length;
if (flag("--check")) {
  console.log(`OK: ${stories} kinds of data, known numbers: ${(result.payload.known ?? []).join(", ") || "none"}`);
  process.exit(0);
}
if (flag("--link")) {
  const packed = deflateSync(Buffer.from(JSON.stringify(data)), { level: 9 }).toString("base64url");
  console.log(`https://ai-wrapped.com/import#z=${packed}`);
  process.exit(0);
}

const here = dirname(fileURLToPath(import.meta.url));
const out = option("-o") ?? "ai-wrapped.html";
const html = fillTemplate(readFileSync(join(here, "wrapped.html"), "utf8"), data);
writeFileSync(out, html);
console.log(`Wrote ${out} (${Math.round(Buffer.byteLength(html) / 1024)} KB). Open it in a browser.`);
