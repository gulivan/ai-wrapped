import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createShaderField, type ShaderField } from "./shader";
export type { ShaderField };
import { THEMES, type ThemeId } from "./palettes";

/* ---------------- shader backdrop ---------------- */

interface BackdropProps {
  theme: ThemeId;
  /** Receives the live field (or null) for camera control. */
  onField?: (field: ShaderField | null) => void;
  seed?: number;
  /** Changing this value triggers a short burst of motion. */
  pulseKey?: unknown;
}

/** One fixed WebGL canvas for the whole page; palette crossfades between stories. */
export const ShaderBackdrop = ({ theme, seed = 0.37, pulseKey, onField }: BackdropProps) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fieldRef = useRef<ShaderField | null>(null);
  const [ready, setReady] = useState(false);
  const current = THEMES[theme];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const field = createShaderField(canvas, { palette: THEMES[theme].palette, seed, scale: 0.5, fps: 30 });
    fieldRef.current = field;
    setReady(field !== null);
    onField?.(field);
    return () => {
      onField?.(null);
      field?.destroy();
      fieldRef.current = null;
    };
    // Created once; palette and seed updates go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fieldRef.current?.setPalette(current.palette, 1100);
  }, [current]);

  useEffect(() => {
    fieldRef.current?.setSeed(seed);
  }, [seed]);

  useEffect(() => {
    fieldRef.current?.pulse(0.6);
  }, [pulseKey]);

  return (
    <div
      className="w-backdrop"
      data-ready={ready ? "true" : "false"}
      style={{ "--w-fallback": current.fallback } as CSSProperties}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} />
    </div>
  );
};

/* ---------------- story visibility ---------------- */

const StorySeenContext = createContext(true);

/** True once the surrounding story has scrolled into view. */
export const useStorySeen = () => useContext(StorySeenContext);

interface StoryProps {
  id: string;
  theme: ThemeId;
  index: number;
  onActive?: (index: number) => void;
  children: ReactNode;
  className?: string;
  /** Skip enter animations (print, reduced motion). */
  instant?: boolean;
  /** When set, the parent decides visibility (deck mode) instead of scrolling. */
  seen?: boolean;
  layerRef?: (node: HTMLElement | null) => void;
}

/** CSS variables a story exposes to its content (accent + palette for letter fills). */
export const themeVars = (theme: ThemeId): CSSProperties => {
  const t = THEMES[theme];
  return {
    "--w-accent": t.accent,
    "--w-soft": t.soft,
    "--w-print-bg": t.fallback,
    "--w-c0": t.hex[0],
    "--w-c1": t.hex[1],
    "--w-c2": t.hex[2],
    "--w-c3": t.hex[3],
  } as CSSProperties;
};

export const Story = ({ id, theme, index, onActive, children, className, instant, seen: seenProp, layerRef }: StoryProps) => {
  const ref = useRef<HTMLElement | null>(null);
  const [seenSelf, setSeen] = useState(Boolean(instant));
  const controlled = seenProp !== undefined;
  const seen = controlled ? seenProp || Boolean(instant) : seenSelf;

  useEffect(() => {
    if (controlled) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.35) {
            setSeen(true);
            onActive?.(index);
          }
        }
      },
      { threshold: [0, 0.35, 0.6] },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [controlled, index, onActive]);

  return (
    <section
      ref={(node) => {
        ref.current = node;
        layerRef?.(node);
      }}
      id={id}
      data-story-index={index}
      data-seen={seen ? "true" : "false"}
      className={`w-story ${className ?? ""}`}
      style={themeVars(theme)}
    >
      <StorySeenContext.Provider value={seen}>
        <div className="w-story-inner">{children}</div>
      </StorySeenContext.Provider>
    </section>
  );
};

/* ---------------- text ---------------- */

/** Headline whose words rise in one by one when the story is seen. */
export const SplitText = ({
  text,
  delay = 0,
  fill,
}: {
  text: string;
  delay?: number;
  /** Animated grainy colour inside the letters. */
  fill?: "accent" | "pearl";
}) => {
  const fillClass = fill === "accent" ? "w-fill" : fill === "pearl" ? "w-fill-pearl" : undefined;
  const words = text.split(" ");
  return (
    <span className="w-words" aria-label={text}>
      {words.map((word, i) => (
        <span key={`${word}-${i}`} className="w-word" aria-hidden="true">
          <span className={fillClass} style={{ "--i": i + delay } as CSSProperties}>
            {word}
          </span>
          {i < words.length - 1 ? " " : null}
        </span>
      ))}
    </span>
  );
};

/* ---------------- numbers ---------------- */

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

interface CountUpProps {
  value: number;
  format: (value: number) => string;
  durationMs?: number;
  delayMs?: number;
  className?: string;
}

/** Counts up from zero the first time its story is seen. */
export const CountUp = ({ value, format, durationMs = 1600, delayMs = 150, className }: CountUpProps) => {
  const seen = useStorySeen();
  const [display, setDisplay] = useState(seen && prefersReducedMotion() ? value : 0);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!seen) return;
    if (startedRef.current || prefersReducedMotion()) {
      setDisplay(value);
      return;
    }
    startedRef.current = true;
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      if (start === 0) start = now + delayMs;
      const progress = Math.max(0, Math.min(1, (now - start) / durationMs));
      const eased = 1 - (1 - progress) ** 4;
      setDisplay(value * eased);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [seen, value, durationMs, delayMs]);

  return <span className={`w-num ${className ?? ""}`}>{format(display)}</span>;
};

/** Index-based stagger helper for `.w-reveal` elements. */
export const stagger = (i: number): CSSProperties => ({ "--i": i }) as CSSProperties;

/* ---------------- logo ---------------- */

export const LogoMark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 32 32" className={className ?? "w-logo-mark"} aria-hidden="true">
    <defs>
      <linearGradient id="w-logo-g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ff6b5e" />
        <stop offset="0.5" stopColor="#9d8bff" />
        <stop offset="1" stopColor="#39c6c9" />
      </linearGradient>
    </defs>
    <circle cx="16" cy="16" r="15" fill="url(#w-logo-g)" />
    <path d="M16 6.5c.9 5.2 4.3 8.6 9.5 9.5-5.2.9-8.6 4.3-9.5 9.5-.9-5.2-4.3-8.6-9.5-9.5 5.2-.9 8.6-4.3 9.5-9.5Z" fill="#0c0b10" />
  </svg>
);
