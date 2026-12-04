import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { SharePayload } from "@shared/shareData";
import WrappedStories, { scenePalette, storyDefs, type RepoControls } from "./WrappedStories";
import { LogoMark } from "./primitives";
import { CrystalBall, SceneBackdrop } from "./scenes";
import { THEMES } from "./palettes";
import { SoundButton } from "./music/SoundButton";

const GlowCursor = lazy(() => import("./rb/GlowCursor"));

interface WrappedShellProps {
  data: SharePayload;
  /** Controls on the right side of the top bar. */
  actions?: ReactNode;
  /** Content for the final story. */
  outro?: ReactNode;
  only?: string[];
  instant?: boolean;
  logoHref?: string;
  /** Local app only: show/hide repository names. */
  repos?: RepoControls;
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

const hasFinePointer = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches;

/**
 * Per-story backgrounds + top bar with story progress + the stories.
 *
 * Deck mode (wide screens): every story is a full-screen layer. Scrolling moves
 * a camera forward: the current slide grows past you and fades while the next
 * one rises out of the depth, and the backgrounds fly past with them. Only the
 * current story's neighbours keep a live background, so at most three run.
 * Flow mode (phones, print, reduced motion): normal scrolling, with a CSS
 * scroll-linked zoom where supported.
 */
const WrappedShell = ({ data, actions, outro, only, instant, logoHref, repos }: WrappedShellProps) => {
  const defs = useMemo(() => storyDefs(data, only), [data, only]);
  const [deck, setDeck] = useState(() => wantsDeck(instant));
  const [active, setActive] = useState(0);
  const [seen, setSeen] = useState<ReadonlySet<number>>(() => new Set([0]));
  const layers = useRef<Array<HTMLElement | null>>([]);
  const scenes = useRef<Array<HTMLElement | null>>([]);
  const fits = useRef<number[]>([]);
  const activeRef = useRef(0);

  useEffect(() => {
    const onResize = () => setDeck(wantsDeck(instant));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [instant]);

  // Flow mode snaps softly; deck mode drives the camera itself (below).
  useEffect(() => {
    if (deck || instant) return;
    const root = document.documentElement;
    root.classList.add("w-snap-soft");
    return () => root.classList.remove("w-snap-soft");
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
        // Focus pull: this slide drifts past the camera and melts into blur.
        const t = -d;
        scale = 1 + t * 0.55 + t * t * 0.35;
        opacity = 1 - smooth(0.05, 0.55, t);
        blur = t * 18;
      } else {
        // The next slide resolves out of the depth.
        scale = 1 - d * 0.16;
        opacity = 1 - smooth(0.25, 0.85, d);
        shiftY = d * 2;
        blur = d * 16;
      }
      node.style.filter = blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : "";
      node.style.visibility = "visible";
      node.style.opacity = opacity.toFixed(3);
      node.style.zIndex = String(defs.length - i);
      node.style.transform = `translate3d(0, ${shiftY}vh, 0) scale(${(scale * fit).toFixed(4)})`;
      node.style.pointerEvents = Math.abs(d) < 0.5 ? "auto" : "none";
      if (Math.abs(d) < 0.85) nextSeen.push(i);
    });

    // Backgrounds: the one you leave flies past and fades, the next one comes up from behind.
    scenes.current.forEach((node, i) => {
      if (!node) return;
      const d = i - progress;
      // Hidden neighbours are taken out of layout so their renderers pause
      // (they stop drawing when not intersecting) until a move brings them in.
      if (d <= -0.999 || d >= 0.999) {
        node.style.opacity = "0";
        node.style.display = "none";
        return;
      }
      node.style.display = "";
      const t = Math.abs(d);
      node.style.opacity = d < 0 ? (1 - smooth(0, 0.9, t)).toFixed(3) : "1";
      node.style.transform = `scale(${(d < 0 ? 1 + t * 0.35 : 1 - t * 0.12).toFixed(4)})`;
      node.style.zIndex = String(defs.length - i);
    });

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
    if (!deck) return;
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

  /* ---- deck: one gesture = one slide, eased camera move ---- */
  const tween = useRef<{ frame: number; target: number } | null>(null);
  // Input is ignored until this time (just after a move ends), so trackpad inertia can't chain slides.
  const cooldownUntil = useRef(0);

  const go = useCallback(
    (index: number) => {
      const target = Math.max(0, Math.min(defs.length - 1, index));
      const vh = window.innerHeight;
      const from = window.scrollY;
      const to = target * vh;
      if (tween.current) cancelAnimationFrame(tween.current.frame);
      if (Math.abs(to - from) < 1) {
        tween.current = null;
        return;
      }
      const duration = Math.min(1300, 750 + Math.abs(to - from) / vh * 180);
      const start = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - start) / duration);
        const eased = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
        // "instant": the page CSS sets smooth scrolling, which would fight the tween.
        window.scrollTo({ top: from + (to - from) * eased, behavior: "instant" });
        if (k < 1) {
          tween.current = { frame: requestAnimationFrame(step), target };
        } else {
          tween.current = null;
          cooldownUntil.current = performance.now() + 400;
        }
      };
      tween.current = { frame: requestAnimationFrame(step), target };
    },
    [defs.length],
  );

  useEffect(() => {
    if (!deck) return;
    let wheelAcc = 0;
    let lastWheel = 0;
    let gestureUsed = false;
    let settleTimer = 0;

    const canScrollInside = (target: EventTarget | null, dy: number) => {
      if (!(target instanceof Element)) return false;
      for (let node: Element | null = target; node && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (!/(auto|scroll)/.test(style.overflowY) || node.scrollHeight <= node.clientHeight + 1) continue;
        if (dy > 0 ? node.scrollTop + node.clientHeight < node.scrollHeight - 1 : node.scrollTop > 0) return true;
      }
      return false;
    };

    const current = () => tween.current?.target ?? Math.round(window.scrollY / window.innerHeight);

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
      if (canScrollInside(event.target, event.deltaY)) return;
      event.preventDefault();
      const now = performance.now();
      // While the camera is moving, swallow input: one gesture = one slide.
      if (tween.current || now < cooldownUntil.current) {
        lastWheel = now;
        gestureUsed = true;
        return;
      }
      // A new gesture starts after a short pause; trackpad inertia stays one gesture.
      if (now - lastWheel > 400) {
        gestureUsed = false;
        wheelAcc = 0;
      }
      lastWheel = now;
      if (gestureUsed) return;
      wheelAcc += event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      if (Math.abs(wheelAcc) < 30) return;
      gestureUsed = true;
      go(current() + (wheelAcc > 0 ? 1 : -1));
    };

    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || event.metaKey || event.ctrlKey || event.altKey) return;
      const next = ["ArrowDown", "PageDown", "ArrowRight", " "].includes(event.key);
      const prev = ["ArrowUp", "PageUp", "ArrowLeft"].includes(event.key) || (event.key === " " && event.shiftKey);
      if (event.key === "Home") go(0);
      else if (event.key === "End") go(defs.length - 1);
      else if (prev) go(current() - 1);
      else if (next) go(current() + 1);
      else return;
      event.preventDefault();
    };

    // Scrollbar drags and touch scrolls settle on the nearest slide.
    const onScroll = () => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        if (!tween.current) go(Math.round(window.scrollY / window.innerHeight));
      }, 160);
    };

    const onResize = () => go(activeRef.current);

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.clearTimeout(settleTimer);
      if (tween.current) cancelAnimationFrame(tween.current.frame);
    };
  }, [deck, defs.length, go]);

  const jump = (index: number) => {
    if (deck) {
      go(index);
      return;
    }
    document.querySelector<HTMLElement>(`[data-story-index="${index}"]`)?.scrollIntoView({ behavior: "smooth" });
  };

  const current = defs[Math.min(active, defs.length - 1)];
  const theme = THEMES[current?.theme ?? "prism"];
  const [cursor] = useState(() => !instant && hasFinePointer());

  return (
    <>
      <div className="w-scenes" data-mode={deck ? "deck" : "flow"} aria-hidden="true">
        {defs.map((def, i) => (
          <div
            key={def.id}
            ref={(node) => {
              scenes.current[i] = node;
            }}
            className="w-scene"
            data-on={i === active ? "true" : "false"}
          >
            {(deck ? Math.abs(i - active) <= 1 : i === active) ? (
              <>
                <SceneBackdrop id={def.background} palette={scenePalette(def.theme)} />
                {def.id === "outro" && def.background === "halo" ? (
                  <div className="w-scene-ball">
                    <CrystalBall color="#5ba1f2" />
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        ))}
      </div>
      {cursor ? (
        <Suspense fallback={null}>
          <GlowCursor
            color={theme.accent}
            secondaryColor={theme.hex[2]}
            quality="medium"
            clickBurst
            style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 25 }}
          />
        </Suspense>
      ) : null}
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
          <div className="flex min-w-0 items-center gap-2">
            {instant ? null : <SoundButton data={data} storyId={current?.id ?? "intro"} />}
            {actions}
          </div>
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
            <WrappedStories data={data} only={only} outro={outro} seen={seen} layerRef={layerRef} repos={repos} />
          </div>
        </>
      ) : (
        <div className="w-scroll w-flow">
          <WrappedStories data={data} only={only} onActive={onActive} outro={outro} instant={instant} repos={repos} />
        </div>
      )}
    </>
  );
};

export default WrappedShell;
