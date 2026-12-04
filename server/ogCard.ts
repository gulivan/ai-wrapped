// Link-preview card (1200x630 PNG) drawn on the server from a share's numbers.
// Shares made in the browser upload their own image; shares from the CLI or an
// agent have none, and before this the page fell back to a generic picture.
// Same layout as src/wrapped/shareImage.ts, with soft colour fields in place
// of the shader (which needs WebGL).

import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { join } from "node:path";
import type { SharePayload } from "../src/shared/shareData";

const W = 1200;
const H = 630;
const FONT_DIR = join(import.meta.dir, "fonts");
const FONT_FILES = ["aw-wide-800.ttf", "aw-wide-700.ttf", "aw-wide-600.ttf", "aw-text-600.ttf", "aw-text-500.ttf"];

let ready: Promise<Uint8Array[]> | null = null;
const setup = () =>
  (ready ??= (async () => {
    const wasm = await Bun.file(require.resolve("@resvg/resvg-wasm/index_bg.wasm")).arrayBuffer();
    await initWasm(wasm);
    return Promise.all(FONT_FILES.map(async (name) => new Uint8Array(await Bun.file(join(FONT_DIR, name)).arrayBuffer())));
  })());

const esc = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

const int = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Math.max(0, value));

const tokens = (value: number) =>
  value < 1000
    ? int(value)
    : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(value);

const usd = (value: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: value >= 100 ? 0 : 2,
  }).format(Math.max(0, value));

const shortDate = (value: string) => {
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed)) return value;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(parsed);
};

const rangeTitle = (range: string): [string, string] => {
  if (range.startsWith("year:")) return [range.slice(5), "Wrapped"];
  const map: Record<string, [string, string]> = {
    last7: ["My week", "in AI"],
    last30: ["My month", "in AI"],
    last90: ["My quarter", "in AI"],
    last365: ["My year", "in AI"],
  };
  return map[range] ?? ["My AI", "Wrapped"];
};

/** Rough advance width of the wide 800 face (used when it can't be measured). */
const wideWidth = (text: string, size: number) => text.length * size * 0.74;

/** Width of the first title word in the wide 800 face, measured by resvg. */
const measureTitle = (text: string, fontBuffers: Uint8Array[]) => {
  try {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="200"><text x="0" y="120" font-family="AW Wide 800" font-size="76" fill="#fff">${esc(text)}</text></svg>`;
    const box = new Resvg(svg, { font: { fontBuffers, loadSystemFonts: false } }).getBBox();
    return box ? box.x + box.width : null;
  } catch {
    return null;
  }
};

export const cardSvg = (data: SharePayload, titleWidth?: number | null): string => {
  const pad = 40;
  const cx = pad;
  const cy = pad;
  const cw = W - pad * 2;
  const ch = H - pad * 2;
  const inner = cx + 48;
  const right = cx + cw - 48;

  const [line1, line2] = rangeTitle(data.range);
  const line2X = inner + (titleWidth ? titleWidth + 76 * 0.32 : wideWidth(`${line1} `, 76));

  const stats: Array<[string, string]> = [
    ["SESSIONS", int(data.totalSessions)],
    ["TOKENS", tokens(data.totalTokens)],
    ["SPEND", usd(data.totalCostUsd)],
    ["ACTIVE DAYS", int(data.activeDays)],
  ];
  const colW = (right - inner) / stats.length;

  const agentTotal = data.agentBreakdown.reduce((sum, row) => sum + row.tokens, 0);
  const agents = [...data.agentBreakdown].sort((a, b) => b.tokens - a.tokens).slice(0, 3);
  const topModel = [...data.modelBreakdown].sort((a, b) => b.tokens - a.tokens)[0];
  const colX = inner + 540;
  const label = (x: number, y: number, text: string) =>
    `<text x="${x}" y="${y}" font-family="AW Wide 600" font-size="13" letter-spacing="1.2" fill="rgba(246,244,251,0.5)">${esc(text)}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="a" cx="18%" cy="22%" r="55%"><stop offset="0" stop-color="#c4675d"/><stop offset="1" stop-color="#c4675d" stop-opacity="0"/></radialGradient>
    <radialGradient id="b" cx="85%" cy="18%" r="50%"><stop offset="0" stop-color="#4b86ff"/><stop offset="1" stop-color="#4b86ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="c" cx="62%" cy="92%" r="55%"><stop offset="0" stop-color="#5ee38f"/><stop offset="1" stop-color="#5ee38f" stop-opacity="0"/></radialGradient>
    <radialGradient id="d" cx="8%" cy="95%" r="45%"><stop offset="0" stop-color="#9d8bff"/><stop offset="1" stop-color="#9d8bff" stop-opacity="0"/></radialGradient>
    <linearGradient id="t" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff9a85"/><stop offset="0.5" stop-color="#7cf0a8"/><stop offset="1" stop-color="#7fa8ff"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="#0d0b10"/>
  <rect width="${W}" height="${H}" fill="url(#a)" opacity="0.9"/>
  <rect width="${W}" height="${H}" fill="url(#b)" opacity="0.85"/>
  <rect width="${W}" height="${H}" fill="url(#c)" opacity="0.7"/>
  <rect width="${W}" height="${H}" fill="url(#d)" opacity="0.6"/>
  <rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="32" fill="rgba(12,11,16,0.86)" stroke="rgba(255,255,255,0.12)"/>
  <text x="${inner}" y="${cy + 120}" font-family="AW Wide 800" font-size="76" fill="#ffffff">${esc(line1)}</text>
  <text x="${line2X}" y="${cy + 120}" font-family="AW Wide 800" font-size="76" fill="url(#t)">${esc(clip(line2, 12))}</text>
  <text x="${inner}" y="${cy + 158}" font-family="AW Wide 600" font-size="16" letter-spacing="1.2" fill="rgba(246,244,251,0.55)">${esc(`${shortDate(data.dateFrom)} – ${shortDate(data.dateTo)}`.toUpperCase())}</text>
  ${stats
    .map(
      ([name, value], i) =>
        `${label(inner + i * colW, cy + 236, name)}<text x="${inner + i * colW}" y="${cy + 288}" font-family="AW Wide 800" font-size="${value.length > 7 ? 36 : 44}" fill="#ffffff">${esc(value)}</text>`,
    )
    .join("\n  ")}
  <rect x="${inner}" y="${cy + 324}" width="${right - inner}" height="1" fill="rgba(255,255,255,0.14)"/>
  ${label(inner, cy + 368, "TOP AGENTS")}
  ${agents
    .map((row, i) => {
      const y = cy + 408 + i * 38;
      const pct = agentTotal > 0 ? `${((row.tokens / agentTotal) * 100).toFixed(0)}%` : "";
      return `<text x="${inner}" y="${y}" font-family="AW Text 500" font-size="18" fill="#b6a8ff">${i + 1}</text>
  <text x="${inner + 30}" y="${y}" font-family="AW Wide 800" font-size="24" fill="#ffffff">${esc(clip(row.label || row.source, 18))}</text>
  <text x="${inner + 440}" y="${y}" text-anchor="end" font-family="AW Text 600" font-size="18" fill="rgba(246,244,251,0.7)">${pct}</text>`;
    })
    .join("\n  ")}
  ${label(colX, cy + 368, "TOP MODEL")}
  <text x="${colX}" y="${cy + 408}" font-family="AW Wide 800" font-size="24" fill="#ffffff">${esc(clip(topModel?.model ?? "—", 26))}</text>
  ${label(colX, cy + 452, "CURRENT STREAK")}
  <text x="${colX}" y="${cy + 488}" font-family="AW Wide 800" font-size="24" fill="#ffffff">${int(data.currentStreakDays)} ${data.currentStreakDays === 1 ? "day" : "days"}</text>
  <text x="${right}" y="${cy + ch - 30}" text-anchor="end" font-family="AW Wide 700" font-size="14" letter-spacing="1.4" fill="rgba(246,244,251,0.6)">AI-WRAPPED.COM</text>
</svg>`;
};

/** PNG bytes of the preview card. */
export const renderCard = async (data: SharePayload): Promise<Uint8Array> => {
  const fontBuffers = await setup();
  const resvg = new Resvg(cardSvg(data, measureTitle(rangeTitle(data.range)[0], fontBuffers)), {
    fitTo: { mode: "width", value: W },
    font: { fontBuffers, loadSystemFonts: false, defaultFontFamily: "AW Text 500" },
  });
  return resvg.render().asPng();
};
