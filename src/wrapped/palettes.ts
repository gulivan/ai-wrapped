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

const BASE = hexToRgb("#1c1a1b");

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

// Heat ramps: [warm, rim, cool, core]. "prism" is the Wrapped 2026 thermal look;
// the others shift it per story.
export const THEMES = {
  prism: theme("prism", "#ffffff", "#ffd9d2", ["#c4675d", "#5ee38f", "#4b86ff", "#e3ecff"], 0.55),
  ember: theme("ember", "#ff8a6e", "#ffd0c2", ["#c9553f", "#ffb347", "#8a7dff", "#ffe6dc"], 0.52),
  lagoon: theme("lagoon", "#7fe3df", "#c9f7f3", ["#2f8f88", "#d6f25a", "#4b86ff", "#e6fffb"], 0.52),
  lime: theme("lime", "#c5e85a", "#e4f5b0", ["#6d8f2e", "#e8ff73", "#ff6b5e", "#fff4dc"], 0.5),
  violet: theme("violet", "#a9a2ff", "#dcd9ff", ["#7353c4", "#ff7ac8", "#39c6c9", "#f0ecff"], 0.52),
  teal: theme("teal", "#6fe0c8", "#c8f7ec", ["#1f8579", "#b3a6ff", "#ff6b5e", "#e2fff6"], 0.5),
  coral: theme("coral", "#ff8a6e", "#ffd0c2", ["#c4675d", "#ffd166", "#9d8bff", "#fff0e6"], 0.52),
  ice: theme("ice", "#bdf4f1", "#e6fffd", ["#3f7f9a", "#c6e84b", "#8a7dff", "#f2ffff"], 0.5),
  night: theme("night", "#b6a8ff", "#ddd6ff", ["#3f3a9e", "#ff5fa2", "#2fc3c4", "#e0dcff"], 0.52),
  /** Finale: the thermal look with spectral beams. */
  spectrum: theme("spectrum", "#ffffff", "#ffd9d2", ["#c4675d", "#5ee38f", "#4b86ff", "#ffffff"], 0.5, 0.75),
} as const satisfies Record<string, StoryTheme>;

export type ThemeId = keyof typeof THEMES;
