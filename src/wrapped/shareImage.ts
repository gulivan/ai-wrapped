// Renders the shareable summary image (1200x630, also used as the link preview).
// Shader still in the background, wide display type on a dark card.

import type { SharePayload } from "@shared/shareData";
import { THEMES } from "./palettes";
import { renderShaderStill, seedFromString } from "./shader";
import { SOURCE_LABELS } from "./lib/constants";
import { formatNumber, formatTokens } from "./lib/formatters";

export const IMAGE_WIDTH = 1200;
export const IMAGE_HEIGHT = 630;
const FAMILY = '"Archivo Wrapped", "Helvetica Neue", Arial, sans-serif';

type Ctx = CanvasRenderingContext2D & { fontStretch?: string; letterSpacing?: string };

const usd = (value: number): string =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: value >= 100 ? 0 : 2,
  }).format(Math.max(0, value));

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

const setFont = (ctx: Ctx, weight: number, size: number, stretch: "normal" | "expanded" | "ultra-expanded", italic = false) => {
  ctx.font = `${italic ? "italic " : ""}${weight} ${size}px ${FAMILY}`;
  if ("fontStretch" in ctx) ctx.fontStretch = stretch;
};

const roundRect = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

const fitText = (ctx: Ctx, text: string, maxWidth: number): string => {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
};

const shortDate = (value: string): string => {
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed)) return value;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(parsed);
};

export const renderSummaryCanvas = async (data: SharePayload): Promise<HTMLCanvasElement> => {
  try {
    await Promise.all([
      document.fonts.load(`800 64px "Archivo Wrapped"`),
      document.fonts.load(`600 20px "Archivo Wrapped"`),
    ]);
  } catch {
    // Fallback fonts are fine.
  }

  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = IMAGE_WIDTH * scale;
  canvas.height = IMAGE_HEIGHT * scale;
  const ctx = canvas.getContext("2d") as Ctx | null;
  if (!ctx) throw new Error("Canvas is not available");
  ctx.scale(scale, scale);

  const theme = THEMES.prism;
  const seed = seedFromString(`${data.dateFrom}:${data.dateTo}:${Math.round(data.totalTokens)}`);
  const field = renderShaderStill(IMAGE_WIDTH, IMAGE_HEIGHT, theme.palette, seed, 18);
  if (field) {
    ctx.drawImage(field, 0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  } else {
    const g = ctx.createLinearGradient(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
    g.addColorStop(0, "#ff6b5e");
    g.addColorStop(0.45, "#9d8bff");
    g.addColorStop(1, "#39c6c9");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  }

  // Card
  const pad = 40;
  const cardX = pad;
  const cardY = pad;
  const cardW = IMAGE_WIDTH - pad * 2;
  const cardH = IMAGE_HEIGHT - pad * 2;
  roundRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.fillStyle = "rgba(12, 11, 16, 0.86)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  ctx.stroke();

  const inner = cardX + 48;
  const right = cardX + cardW - 48;

  // Title
  const [line1, line2] = rangeTitle(data.range);
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "alphabetic";
  setFont(ctx, 800, 76, "ultra-expanded");
  ctx.fillText(line1, inner, cardY + 120);
  const line1Width = ctx.measureText(`${line1} `).width;
  setFont(ctx, 800, 76, "ultra-expanded", true);
  const titleGradient = ctx.createLinearGradient(inner + line1Width, 0, inner + line1Width + 420, 0);
  titleGradient.addColorStop(0, "#ff8a6e");
  titleGradient.addColorStop(0.5, "#b6a8ff");
  titleGradient.addColorStop(1, "#7fe3df");
  ctx.fillStyle = titleGradient;
  ctx.fillText(fitText(ctx, line2, right - inner - line1Width), inner + line1Width, cardY + 120);

  setFont(ctx, 600, 16, "expanded");
  ctx.fillStyle = "rgba(246,244,251,0.55)";
  ctx.fillText(`${shortDate(data.dateFrom)} – ${shortDate(data.dateTo)}`.toUpperCase(), inner, cardY + 158);

  // Stats row
  const stats: Array<[string, string]> = [
    ["SESSIONS", formatNumber(data.totalSessions)],
    ["TOKENS", formatTokens(data.totalTokens)],
    ["SPEND", usd(data.totalCostUsd)],
    ["ACTIVE DAYS", formatNumber(data.activeDays)],
  ];
  const colW = (right - inner) / stats.length;
  stats.forEach(([label, value], i) => {
    const x = inner + i * colW;
    setFont(ctx, 600, 13, "expanded");
    ctx.fillStyle = "rgba(246,244,251,0.5)";
    ctx.fillText(label, x, cardY + 236);
    setFont(ctx, 800, 44, "ultra-expanded");
    ctx.fillStyle = "#ffffff";
    ctx.fillText(fitText(ctx, value, colW - 16), x, cardY + 288);
  });

  // Divider
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fillRect(inner, cardY + 324, right - inner, 1);

  // Top agents
  const totalAgentTokens = data.agentBreakdown.reduce((sum, row) => sum + row.tokens, 0);
  const agents = [...data.agentBreakdown].sort((a, b) => b.tokens - a.tokens).slice(0, 3);
  setFont(ctx, 600, 13, "expanded");
  ctx.fillStyle = "rgba(246,244,251,0.5)";
  ctx.fillText("TOP AGENTS", inner, cardY + 368);
  agents.forEach((row, i) => {
    const y = cardY + 408 + i * 38;
    setFont(ctx, 500, 18, "normal");
    ctx.fillStyle = "#b6a8ff";
    ctx.fillText(String(i + 1), inner, y);
    setFont(ctx, 800, 24, "expanded");
    ctx.fillStyle = "#ffffff";
    ctx.fillText(fitText(ctx, row.label || SOURCE_LABELS[row.source], 300), inner + 30, y);
    setFont(ctx, 600, 18, "normal");
    ctx.fillStyle = "rgba(246,244,251,0.7)";
    const pct = totalAgentTokens > 0 ? `${((row.tokens / totalAgentTokens) * 100).toFixed(0)}%` : "";
    ctx.textAlign = "right";
    ctx.fillText(pct, inner + 440, y);
    ctx.textAlign = "left";
  });

  // Top model + streak
  const topModel = [...data.modelBreakdown].sort((a, b) => b.tokens - a.tokens)[0];
  const colX = inner + 540;
  setFont(ctx, 600, 13, "expanded");
  ctx.fillStyle = "rgba(246,244,251,0.5)";
  ctx.fillText("TOP MODEL", colX, cardY + 368);
  setFont(ctx, 800, 24, "expanded");
  ctx.fillStyle = "#ffffff";
  ctx.fillText(fitText(ctx, topModel?.model ?? "—", right - colX), colX, cardY + 408);
  setFont(ctx, 600, 13, "expanded");
  ctx.fillStyle = "rgba(246,244,251,0.5)";
  ctx.fillText("CURRENT STREAK", colX, cardY + 452);
  setFont(ctx, 800, 24, "expanded");
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`${formatNumber(data.currentStreakDays)} ${data.currentStreakDays === 1 ? "day" : "days"}`, colX, cardY + 488);

  setFont(ctx, 700, 14, "expanded");
  ctx.fillStyle = "rgba(246,244,251,0.6)";
  ctx.textAlign = "right";
  ctx.fillText("AI-WRAPPED.COM", right, cardY + cardH - 30);
  ctx.textAlign = "left";

  return canvas;
};

export const canvasToPngBase64 = (canvas: HTMLCanvasElement): string =>
  canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");

/** Small JPEG (1200x630) for link previews; grain makes PNGs several MB. */
export const canvasToPreviewJpegBase64 = (canvas: HTMLCanvasElement): string => {
  const small = document.createElement("canvas");
  small.width = IMAGE_WIDTH;
  small.height = IMAGE_HEIGHT;
  small.getContext("2d")?.drawImage(canvas, 0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  return small.toDataURL("image/jpeg", 0.86).replace(/^data:image\/jpeg;base64,/, "");
};
