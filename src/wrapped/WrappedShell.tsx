import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { SharePayload } from "@shared/shareData";
import WrappedStories, { storyDefs } from "./WrappedStories";
import { LogoMark, ShaderBackdrop, type ShaderField } from "./primitives";
import { seedFromString } from "./shader";

interface WrappedShellProps {
  data: SharePayload;
  /** Controls on the right side of the top bar. */
  actions?: ReactNode;
  /** Content for the final story. */
  outro?: ReactNode;
  only?: string[];
  instant?: boolean;
  logoHref?: string;
}

const DECK_MIN_WIDTH = 760;
const TOPBAR_SPACE = 96;

const smooth = (edge0: number, edge1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

const wantsDeck = (instant?: boolean) =>
  !instant &&
  typeof window !== "undefined" &&
  window.innerWidth >= DECK_MIN_WIDTH &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
  !window.matchMedia("print").matches;

/**
 * Fixed shader backdrop + top bar with story progress + the stories.
 *
 * Deck mode (wide screens): every story is a full-screen layer. Scrolling moves
 * a camera forward: the current slide grows past you and fades while the next
 * one rises out of the depth, and the shader field zooms with it.
 * Flow mode (phones, print, reduced motion): normal scrolling, with a CSS
 * scroll-linked zoom where supported.
 */
const WrappedShell = ({ data, actions, outro, only, instant, logoHref }: WrappedShellProps) => {
  const defs = useMemo(() => storyDefs(data, only), [data, only]);
  const [deck, setDeck] = useState(() => wantsDeck(instant));
  const [active, setActive] = useState(0);
  const [seen, setSeen] = useState<ReadonlySet<number>>(() => new Set([0]));
  const layers = useRef<Array<HTMLElement | null>>([]);
  const fits = useRef<number[]>([]);
  const fieldRef = useRef<ShaderField | null>(null);
  const activeRef = useRef(0);
  const seed = useMemo(
    () => seedFromString(`${data.dateFrom}:${data.dateTo}:${Math.round(data.totalTokens)}`),
    [data.dateFrom, data.dateTo, data.totalTokens],
  );

  useEffect(() => {
    const onResize = () => setDeck(wantsDeck(instant));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [instant]);

  // Snap the document to stories.
  useEffect(() => {
    const root = document.documentElement;
    const cls = deck ? "w-snap" : "w-snap-soft";
    if (!instant) root.classList.add(cls);
    return () => root.classList.remove(cls);
  }, [deck, instant]);

  const onActive = useCallback((index: number) => {
    activeRef.current = index;
    setActive(index);
  }, []);

  const layerRef = useCallback(
    (index: number) => (node: HTMLElement | null) => {
      layers.current[index] = node;
    },
    [],
  );

  /* ---- deck: scroll -> camera ---- */
  const render = useCallback(() => {
    const vh = window.innerHeight;
    const progress = Math.max(0, Math.min(defs.length - 1, window.scrollY / vh));
    const nextSeen: number[] = [];

    layers.current.forEach((node, i) => {
      if (!node) return;
      const d = i - progress;
      const fit = fits.current[i] ?? 1;
      if (d <= -0.98 || d >= 0.98) {
        node.style.visibility = "hidden";
        node.style.pointerEvents = "none";
        return;
      }
      let scale: number;
      let opacity: number;
      let shiftY = 0;
      let blur = 0;
      if (d < 0) {
        // Camera flies through this slide.
        const t = -d;
        scale = 1 + t * 0.6 + t * t * 2.4;
        opacity = 1 - smooth(0.04, 0.42, t);
        blur = t * 10;
      } else {
        // Next slide comes up out of the depth.
        scale = 1 - d * 0.42;
        opacity = 1 - smooth(0.2, 0.75, d);
        shiftY = d * 3;
        blur = d * 6;
      }
      node.style.filter = blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : "";
      node.style.visibility = "visible";
      node.style.opacity = opacity.toFixed(3);
      node.style.zIndex = String(defs.length - i);
      node.style.transform = `translate3d(0, ${shiftY}vh, 0) scale(${(scale * fit).toFixed(4)})`;
      node.style.pointerEvents = Math.abs(d) < 0.5 ? "auto" : "none";
      if (Math.abs(d) < 0.85) nextSeen.push(i);
    });

    // Camera push on the shader: zooms in mid-transition, settles on arrival.
    const frac = progress - Math.floor(progress);
    fieldRef.current?.setZoom(1 - 0.32 * Math.sin(Math.PI * frac));

    const nearest = Math.round(progress);
    if (nearest !== activeRef.current) onActive(nearest);
    if (nextSeen.length > 0) {
      setSeen((current) => (nextSeen.every((i) => current.has(i)) ? current : new Set([...current, ...nextSeen])));
    }
  }, [defs.length, onActive]);

  // Content taller than the viewport is scaled down to fit its layer.
  useLayoutEffect(() => {
    if (!deck) return;
    const measure = () => {
      const available = window.innerHeight - TOPBAR_SPACE - 24;
      layers.current.forEach((node, i) => {
        const inner = node?.firstElementChild as HTMLElement | null;
        if (!inner) return;
        fits.current[i] = Math.min(1, available / Math.max(1, inner.scrollHeight));
      });
      render();
    };
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    layers.current.forEach((node) => node?.firstElementChild && observer?.observe(node.firstElementChild));
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [deck, defs, render]);

  useEffect(() => {
    if (!deck) {
      fieldRef.current?.setZoom(1);
      return;
    }
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        render();
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    render();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [deck, render]);

  const jump = (index: number) => {
    if (deck) {
      window.scrollTo({ top: index * window.innerHeight, behavior: "smooth" });
      return;
    }
    document.querySelector<HTMLElement>(`[data-story-index="${index}"]`)?.scrollIntoView({ behavior: "smooth" });
  };

  const theme = defs[Math.min(active, defs.length - 1)]?.theme ?? "prism";

  return (
    <>
      <ShaderBackdrop
        theme={theme}
        seed={seed}
        pulseKey={active}
        onField={(field) => {
          fieldRef.current = field;
        }}
      />
      <header className="w-topbar">
        <div className="w-topbar-inner">
          <a
            className="w-logo"
            href={logoHref ?? "#intro"}
            onClick={(event) => {
              if (!logoHref) {
                event.preventDefault();
                jump(0);
              }
            }}
          >
            <LogoMark />
            <span>AI Wrapped</span>
          </a>
          <div className="flex min-w-0 items-center gap-2">{actions}</div>
        </div>
        <nav className="w-progress" aria-label="Stories">
          {defs.map((def, i) => (
            <button
              key={def.id}
              type="button"
              title={def.label}
              aria-label={def.label}
              aria-current={i === active ? "step" : undefined}
              data-state={i < active ? "done" : i === active ? "active" : "todo"}
              onClick={() => jump(i)}
            >
              <span />
            </button>
          ))}
        </nav>
      </header>
      {deck ? (
        <>
          <div className="w-deck-track" aria-hidden="true">
            {defs.map((def) => (
              <div key={def.id} />
            ))}
          </div>
          <div className="w-deck-stage">
            <WrappedStories data={data} only={only} outro={outro} seen={seen} layerRef={layerRef} />
          </div>
        </>
      ) : (
        <div className="w-scroll w-flow">
          <WrappedStories data={data} only={only} onActive={onActive} outro={outro} instant={instant} />
        </div>
      )}
    </>
  );
};

export default WrappedShell;
