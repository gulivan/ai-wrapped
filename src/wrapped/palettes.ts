import { hexToRgb, type ShaderPalette } from "./shader";

export interface StoryTheme {
  id: string;
  /** Headline / highlight colour used on top of the dark base. */
  accent: string;
  /** Soft colour used for secondary text and rules. */
  soft: string;
  /** CSS fallback when WebGL is missing (and for print). */
  fallback: string;
  /** Palette as hex, for animated letter fills. */
  hex: [string, string, string, string];
  palette: ShaderPalette;
}

const BASE = hexToRgb("#0c0b10");

const theme = (
  id: string,
  accent: string,
  soft: string,
  colors: [string, string, string, string],
  coverage: number,
  beams = 0,
): StoryTheme => ({
  id,
  accent,
  soft,
  hex: colors,
  fallback: `radial-gradient(60% 55% at 15% 10%, ${colors[0]}cc 0%, transparent 60%),
radial-gradient(55% 50% at 90% 20%, ${colors[1]}aa 0%, transparent 60%),
radial-gradient(60% 55% at 80% 95%, ${colors[2]}aa 0%, transparent 62%),
radial-gradient(50% 45% at 10% 90%, ${colors[3]}99 0%, transparent 60%), #0c0b10`,
  palette: {
    colors: colors.map(hexToRgb) as ShaderPalette["colors"],
    coverage,
    base: BASE,
    beams,
  },
});

export const THEMES = {
  prism: theme("prism", "#ffffff", "#d9d4ff", ["#ff6b5e", "#9d8bff", "#c9f7f3", "#39c6c9"], 0.9, 0.55),
  ember: theme("ember", "#ff7a6b", "#ffc2b8", ["#ff5a4f", "#8fb339", "#d9fff5", "#8a7dff"], 0.55),
  lagoon: theme("lagoon", "#7fe3df", "#c9f7f3", ["#2fc3c4", "#c6e84b", "#9b8cff", "#e6fffb"], 0.5),
  lime: theme("lime", "#c5e85a", "#e4f5b0", ["#a6c83a", "#3b5d1c", "#ff6b5e", "#d8ffe9"], 0.5),
  violet: theme("violet", "#a9a2ff", "#dcd9ff", ["#8a7dff", "#2fc3c4", "#ff7ac8", "#e9e6ff"], 0.5),
  teal: theme("teal", "#6fe0c8", "#c8f7ec", ["#1fb5a3", "#9d8bff", "#e2fff6", "#ff6b5e"], 0.48),
  coral: theme("coral", "#ff8a6e", "#ffd0c2", ["#ff6b5e", "#ffb347", "#c9f7f3", "#9d8bff"], 0.5),
  ice: theme("ice", "#bdf4f1", "#e6fffd", ["#9fe9ea", "#8a7dff", "#c6e84b", "#ff6b5e"], 0.5),
  night: theme("night", "#b6a8ff", "#ddd6ff", ["#5b4bff", "#ff5fa2", "#2fc3c4", "#c9c2ff"], 0.55, 0.35),
  /** Finale: spectral beams over a dark field. */
  spectrum: theme("spectrum", "#ffffff", "#e6e1ff", ["#ff3d6e", "#ffb347", "#5b8cff", "#c9f7f3"], 0.4, 1),
} as const satisfies Record<string, StoryTheme>;

export type ThemeId = keyof typeof THEMES;
