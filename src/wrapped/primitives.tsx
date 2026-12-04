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
import { THEMES, type ThemeId } from "./palettes";

/* ---------------- shader backdrop ---------------- */

interface BackdropProps {
  theme: ThemeId;
  seed?: number;
  /** Changing this value triggers a short burst of motion. */
  pulseKey?: unknown;
}

/** One fixed WebGL canvas for the whole page; palette crossfades between stories. */
export const ShaderBackdrop = ({ theme, seed = 0.37, pulseKey }: BackdropProps) => {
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
    return () => {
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
    fieldRef.current?.pulse(1);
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
}

export const Story = ({ id, theme, index, onActive, children, className, instant }: StoryProps) => {
  const ref = useRef<HTMLElement | null>(null);
  const [seen, setSeen] = useState(Boolean(instant));
  const t = THEMES[theme];

  useEffect(() => {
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
  }, [index, onActive]);

  return (
    <section
      ref={ref}
      id={id}
      data-story-index={index}
      data-seen={seen ? "true" : "false"}
      className={`w-story ${className ?? ""}`}
      style={
        {
          "--w-accent": t.accent,
          "--w-soft": t.soft,
          "--w-print-bg": t.fallback,
        } as CSSProperties
      }
    >
      <StorySeenContext.Provider value={seen}>
        <div className="w-story-inner">{children}</div>
      </StorySeenContext.Provider>
    </section>
  );
};

/* ---------------- text ---------------- */

/** Headline whose words rise in one by one when the story is seen. */
export const SplitText = ({ text, delay = 0 }: { text: string; delay?: number }) => {
  const words = text.split(" ");
  return (
    <span className="w-words" aria-label={text}>
      {words.map((word, i) => (
        <span key={`${word}-${i}`} className="w-word" aria-hidden="true">
          <span style={{ "--i": i + delay } as CSSProperties}>{word}</span>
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
