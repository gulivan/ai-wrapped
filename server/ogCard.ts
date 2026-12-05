// Link-preview card (1200x630 PNG) drawn on the server from a share's numbers.
// Shares made in the browser upload their own image; shares from the CLI or an
// agent have none, and before this the page fell back to a generic picture.
// Same layout as src/wrapped/shareImage.ts, with soft colour fields in place
// of the shader (which needs WebGL).

import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { join } from "node:path";
import { cloudUnit, knows, rankCloud, type SharePayload } from "../src/shared/shareData";
import { BRAND_COLORS, brandForAgent, brandForModel, brandPath, type BrandId } from "../src/shared/brands";
import { CARD_TYPE_LABELS, cardStyle, RARITY_LABELS } from "../src/shared/cardStyle";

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

/** An agent's or model's logo at (x, y), `size` px; a letter badge when the brand is unknown. */
const logo = (brand: BrandId | null, name: string, x: number, y: number, size: number) => {
  if (brand) {
    return `<g transform="translate(${x} ${y}) scale(${(size / 24).toFixed(4)})"><path d="${brandPath(brand)}" fill="${BRAND_COLORS[brand]}"/></g>`;
  }
  const letter = esc(name.replace(/[^a-z0-9]/gi, "").charAt(0).toUpperCase() || "?");
  const r = size / 2;
  return `<g transform="translate(${x} ${y})"><circle cx="${r}" cy="${r}" r="${r - 1}" fill="none" stroke="rgba(246,244,251,0.7)" stroke-width="1.5"/><text x="${r}" y="${(size * 0.7).toFixed(1)}" text-anchor="middle" font-family="AW Wide 800" font-size="${(size * 0.5).toFixed(1)}" fill="rgba(246,244,251,0.85)">${letter}</text></g>`;
};

/** A five-point star path (the font has no ★). */
const star = (x: number, y: number, r: number) =>
  Array.from({ length: 10 }, (_, i) => {
    const radius = i % 2 === 0 ? r : r * 0.45;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${i === 0 ? "M" : "L"}${(x + radius * Math.cos(angle)).toFixed(1)} ${(y + radius * Math.sin(angle)).toFixed(1)}`;
  }).join(" ") + "Z";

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
  // Collectible look from the results (see src/shared/cardStyle.ts).
  const card = cardStyle(data);
  const [c1, c2, c3] = card.colors;
  const typeLabel = CARD_TYPE_LABELS[card.type].toUpperCase();
  const typeWidth = 30 + typeLabel.length * 12.8;
  const rarityWidth = RARITY_LABELS[card.rarity - 1].length * 13.2;
  const line2X = inner + (titleWidth ? titleWidth + 76 * 0.32 : wideWidth(`${line1} `, 76));

  // Only numbers that are known (partial recaps leave some out).
  const all: Array<[string, string] | null> = [
    knows(data, "sessions") ? [data.sessionUnit === "conversations" ? "CONVERSATIONS" : "SESSIONS", int(data.totalSessions)] : null,
    data.known && data.totalMessages !== undefined ? ["MESSAGES", int(data.totalMessages)] : null,
    knows(data, "tokens") ? ["TOKENS", tokens(data.totalTokens)] : null,
    knows(data, "cost") ? ["SPEND", usd(data.totalCostUsd)] : null,
    knows(data, "activeDays") ? ["ACTIVE DAYS", int(data.activeDays)] : null,
  ];
  const stats = all.filter((row): row is [string, string] => row !== null).slice(0, 4);
  const colW = (right - inner) / Math.max(stats.length, 4);

  // Coding agents, or chat apps for a recap without them.
  const rowsSource =
    data.agentBreakdown.length > 0
      ? data.agentBreakdown.map((row) => ({ label: row.label || row.source, value: row.tokens, brand: brandForAgent(row.source) }))
      : // Chat apps: ranked by a measure they all have, no percentages without one.
        rankCloud(data.cloud ?? []).map(({ row, part }) => ({ label: row.label, value: part ?? 0, brand: brandForModel(row.label) }));
  const comparable = data.agentBreakdown.length > 0 || cloudUnit(data.cloud ?? []) !== null;
  const agentTotal = comparable ? rowsSource.reduce((sum, row) => sum + row.value, 0) : 0;
  const agents = [...rowsSource]
    .sort((a, b) => (comparable ? b.value - a.value : 0))
    .filter((row) => agentTotal === 0 || row.value / agentTotal >= 0.005)
    .slice(0, 3);
  const agentsTitle = data.agentBreakdown.length > 0 ? "TOP AGENTS" : "WHERE YOU USED AI";
  const topModel = [...data.modelBreakdown].sort((a, b) => b.tokens - a.tokens)[0];
  const colX = inner + 540;
  // Label, value, and a logo for the model.
  const side: Array<[string, string, BrandId | null | undefined]> = [];
  // The archetype is already the card's name unless a portrait named it.
  if (data.recap?.archetype && card.name !== data.recap.archetype.name) side.push(["ARCHETYPE", data.recap.archetype.name, undefined]);
  if (topModel) side.push(["TOP MODEL", topModel.model, brandForModel(topModel.model)]);
  if (knows(data, "streak")) side.push(["CURRENT STREAK", `${int(data.currentStreakDays)} ${data.currentStreakDays === 1 ? "day" : "days"}`, undefined]);
  if (side.length < 2 && data.recap?.topics?.[0]) side.push(["TOP TOPIC", data.recap.topics[0].name, undefined]);
  side.splice(2);
  const label = (x: number, y: number, text: string) =>
    `<text x="${x}" y="${y}" font-family="AW Wide 600" font-size="13" letter-spacing="1.2" fill="rgba(246,244,251,0.5)">${esc(text)}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="a" cx="18%" cy="22%" r="55%"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c1}" stop-opacity="0"/></radialGradient>
    <radialGradient id="b" cx="85%" cy="18%" r="50%"><stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${c2}" stop-opacity="0"/></radialGradient>
    <radialGradient id="c" cx="62%" cy="92%" r="55%"><stop offset="0" stop-color="${c3}"/><stop offset="1" stop-color="${c3}" stop-opacity="0"/></radialGradient>
    <radialGradient id="d" cx="8%" cy="95%" r="45%"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c1}" stop-opacity="0"/></radialGradient>
    <linearGradient id="t" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c1}"/><stop offset="0.5" stop-color="${c3}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
    <linearGradient id="frame" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="0.5" stop-color="${c2}"/><stop offset="1" stop-color="${c3}"/></linearGradient>
    <filter id="glow" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="9"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="#0d0b10"/>
  <rect width="${W}" height="${H}" fill="url(#a)" opacity="0.9"/>
  <rect width="${W}" height="${H}" fill="url(#b)" opacity="0.85"/>
  <rect width="${W}" height="${H}" fill="url(#c)" opacity="0.7"/>
  <rect width="${W}" height="${H}" fill="url(#d)" opacity="0.6"/>
  <rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="32" fill="none" stroke="url(#frame)" stroke-width="6" filter="url(#glow)" opacity="0.9"/>
  <rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="32" fill="rgba(12,11,16,0.88)" stroke="url(#frame)" stroke-width="3"/>
  <rect x="${inner}" y="${cy + 24}" width="${typeWidth}" height="30" rx="15" fill="${c1}" fill-opacity="0.16" stroke="${c1}" stroke-opacity="0.75"/>
  <text x="${inner + 14}" y="${cy + 44}" font-family="AW Wide 700" font-size="13" letter-spacing="1.6" fill="${c1}">${esc(typeLabel)}</text>
  <text x="${right}" y="${cy + 44}" text-anchor="end" font-family="AW Wide 700" font-size="13" letter-spacing="1.4" fill="${c3}">${RARITY_LABELS[card.rarity - 1].toUpperCase()}</text>
  ${[0, 1, 2, 3, 4]
    .map((i) => `<path d="${star(right - rarityWidth - 22 - (4 - i) * 21, cy + 39, 8)}" fill="${c3}" fill-opacity="${i < card.rarity ? 1 : 0.22}"/>`)
    .join("")}
  <text x="${inner}" y="${cy + 120}" font-family="AW Wide 800" font-size="76" fill="#ffffff">${esc(line1)}</text>
  <text x="${line2X}" y="${cy + 120}" font-family="AW Wide 800" font-size="76" fill="url(#t)">${esc(clip(line2, 12))}</text>
  <text x="${inner}" y="${cy + 158}" font-family="AW Wide 600" font-size="16" letter-spacing="1.2" fill="rgba(246,244,251,0.55)">${esc(`${shortDate(data.dateFrom)} – ${shortDate(data.dateTo)}`.toUpperCase())}</text>
  ${card.name ? `<text x="${right}" y="${cy + 158}" text-anchor="end" font-family="AW Wide 800" font-size="20" fill="${c3}">${esc(clip(card.name, 30))}</text>` : ""}
  ${stats
    .map(
      ([name, value], i) =>
        `${label(inner + i * colW, cy + 236, name)}<text x="${inner + i * colW}" y="${cy + 288}" font-family="AW Wide 800" font-size="${value.length > 7 ? 36 : 44}" fill="#ffffff">${esc(value)}</text>`,
    )
    .join("\n  ")}
  <rect x="${inner}" y="${cy + 324}" width="${right - inner}" height="1" fill="rgba(255,255,255,0.14)"/>
  ${agents.length > 0 ? label(inner, cy + 368, agentsTitle) : ""}
  ${agents
    .map((row, i) => {
      const y = cy + 408 + i * 38;
      const pct = agentTotal > 0 && agents.length > 1 ? `${((row.value / agentTotal) * 100).toFixed(0)}%` : "";
      return `<text x="${inner}" y="${y}" font-family="AW Text 500" font-size="18" fill="#b6a8ff">${i + 1}</text>
  ${logo(row.brand, row.label, inner + 28, y - 21, 24)}
  <text x="${inner + 64}" y="${y}" font-family="AW Wide 800" font-size="24" fill="#ffffff">${esc(clip(row.label, 16))}</text>
  <text x="${inner + 440}" y="${y}" text-anchor="end" font-family="AW Text 600" font-size="18" fill="rgba(246,244,251,0.7)">${pct}</text>`;
    })
    .join("\n  ")}
  ${side
    .map(
      ([name, value, brand], i) =>
        `${label(colX, cy + 368 + i * 84, name)}${brand !== undefined ? logo(brand, value, colX, cy + 387 + i * 84, 24) : ""}<text x="${brand !== undefined ? colX + 36 : colX}" y="${cy + 408 + i * 84}" font-family="AW Wide 800" font-size="24" fill="#ffffff">${esc(clip(value, brand !== undefined ? 24 : 26))}</text>`,
    )
    .join("\n  ")}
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
