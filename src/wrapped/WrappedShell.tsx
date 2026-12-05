import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { SharePayload } from "@shared/shareData";
import WrappedStories, { scenePalette, storyDefs, type RepoControls } from "./WrappedStories";
import { LogoMark } from "./primitives";
import { CrystalBall, SceneBackdrop, type SceneCenter } from "./scenes";
import { THEMES } from "./palettes";
import { requestSound, SoundButton } from "./music/SoundButton";
import { resolveLocale, setLocale, t } from "./i18n";
import { calmMotion, setCalmMotion, systemPrefersReducedMotion } from "./motion";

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

const TOPBAR_SPACE = 96;
/** How long each story stays before moving on by itself. */
const STORY_MS: Record<string, number> = { intro: 7000 };
const DEFAULT_STORY_MS = 10_000;
const HOLD_MS = 280;

const smooth = (edge0: number, edge1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

const wantsDeck = (instant?: boolean) =>
  !instant &&
  typeof window !== "undefined" &&
  !calmMotion() &&
  !window.matchMedia("print").matches;

const hasFinePointer = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches;

/** Taps on these never turn the page. */
const INTERACTIVE = "a, button, select, input, textarea, label, summary, [role='button'], [data-no-tap], .w-heat, .w-bars";

/**
 * Per-story backgrounds + top bar with story progress + the stories.
 *
 * Deck mode (default, phones included): every story is a full-screen layer and
 * a camera moves between them: the current slide grows past you and fades
 * while the next one rises out of the depth, and the backgrounds fly past with
 * them. Stories move on by themselves (the progress bar fills); wheel, keys,
 * swipes and taps on the screen edges move too, and holding a finger pauses.
 * Only the current story's neighbours keep a live background.
 * Flow mode (print, reduced motion): a plain scrolling page.
 */
const WrappedShell = ({ data, actions, outro, only, instant, logoHref, repos }: WrappedShellProps) => {
  // Language first, so every story renders in it: the agent's (its notes are
  // written in it), else the browser's.
  const locale = resolveLocale(data.notes?.lang);
  setLocale(locale);
  const defs = useMemo(() => storyDefs(data, only), [data, only, locale]);
  // Start screen: one tap turns the sound on (phones need it) and starts the stories.
  const [gate, setGate] = useState(() => !instant);
  const gateRef = useRef(gate);
  gateRef.current = gate;
  const [deck] = useState(() => wantsDeck(instant));
  const [active, setActive] = useState(0);
  const [seen, setSeen] = useState<ReadonlySet<number>>(() => new Set(instant ? [0] : []));
  const [autoplay, setAutoplay] = useState(true);
  const layers = useRef<Array<HTMLElement | null>>([]);
  const scenes = useRef<Array<HTMLElement | null>>([]);
  const bars = useRef<Array<HTMLElement | null>>([]);
  const fits = useRef<number[]>([]);
  const activeRef = useRef(0);
  const progressRef = useRef(0);
  const holding = useRef(false);
  // Where each story's focal element (e.g. the #1 model logo) rests on screen,
  // so its background (the light tunnel) can centre on it.
  const [anchors, setAnchors] = useState<Record<number, SceneCenter>>({});

  // The deck owns the screen: no page scrolling underneath it.
  useEffect(() => {
    if (!deck) return;
    const root = document.documentElement;
    root.classList.add("w-deck-lock");
    return () => root.classList.remove("w-deck-lock");
  }, [deck]);

  const defsRef = useRef(defs);
  const activeIdRef = useRef(defs[0]?.id ?? "intro");
  const onActive = useCallback((index: number) => {
    activeRef.current = index;
    activeIdRef.current = defsRef.current[index]?.id ?? activeIdRef.current;
    setActive(index);
  }, []);


  const layerRef = useCallback(
    (index: number) => (node: HTMLElement | null) => {
      layers.current[index] = node;
    },
    [],
  );

  /* ---- deck: camera position -> layers ---- */
  const render = useCallback(() => {
    const progress = progressRef.current;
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

      // Resting position of the focal element: undo this frame's transition
      // scale and shift (the fit scale stays, it applies at rest too).
      const anchor = node.querySelector("[data-tunnel-anchor]");
      if (anchor) {
        const w = window.innerWidth;
        const h = window.innerHeight;
        const r = anchor.getBoundingClientRect();
        const restX = w / 2 + (r.left + r.width / 2 - w / 2) / scale;
        const restY = h / 2 + (r.top + r.height / 2 - h / 2 - (shiftY / 100) * h) / scale;
        const side = Math.min(w, h);
        const next: SceneCenter = [(restX - w / 2) / side, (h / 2 - restY) / side];
        setAnchors((all) => {
          const prev = all[i];
          if (prev && Math.abs(prev[0] - next[0]) < 0.004 && Math.abs(prev[1] - next[1]) < 0.004) return all;
          return { ...all, [i]: next };
        });
      }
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
    // Nothing animates in behind the start screen.
    if (nextSeen.length > 0 && !gateRef.current) {
      setSeen((current) => (nextSeen.every((i) => current.has(i)) ? current : new Set([...current, ...nextSeen])));
    }
  }, [defs.length, onActive]);

  // Content taller than the screen is scaled down to fit its layer.
  useLayoutEffect(() => {
    if (!deck) return;
    const measure = () => {
      const available = window.innerHeight - TOPBAR_SPACE - 16;
      const width = window.innerWidth;
      layers.current.forEach((node, i) => {
        const inner = node?.firstElementChild as HTMLElement | null;
        if (!inner) return;
        const fitHeight = available / Math.max(1, inner.scrollHeight);
        const fitWidth = width / Math.max(1, inner.scrollWidth);
        fits.current[i] = Math.min(1, fitHeight, fitWidth);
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

  /* ---- deck: eased camera move between stories ---- */
  const tween = useRef<{ frame: number; target: number } | null>(null);
  // Input is ignored until this time (just after a move ends), so trackpad inertia can't chain slides.
  const cooldownUntil = useRef(0);
  const elapsed = useRef(0);

  const go = useCallback(
    (index: number) => {
      // The start screen holds the deck on the first story until it's dismissed.
      if (gateRef.current) return;
      const target = Math.max(0, Math.min(defs.length - 1, index));
      const from = progressRef.current;
      if (tween.current) cancelAnimationFrame(tween.current.frame);
      elapsed.current = 0;
      if (Math.abs(target - from) < 0.001) {
        tween.current = null;
        return;
      }
      const duration = Math.min(1300, 750 + Math.abs(target - from) * 180);
      const start = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - start) / duration);
        const eased = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
        progressRef.current = from + (target - from) * eased;
        render();
        if (k < 1) {
          tween.current = { frame: requestAnimationFrame(step), target };
        } else {
          tween.current = null;
          elapsed.current = 0;
          cooldownUntil.current = performance.now() + 400;
        }
      };
      tween.current = { frame: requestAnimationFrame(step), target };
    },
    [defs.length, render],
  );

  const currentIndex = useCallback(() => tween.current?.target ?? Math.round(progressRef.current), []);

  useEffect(() => {
    if (!deck) return;
    render();
    let wheelAcc = 0;
    let lastWheel = 0;
    let gestureUsed = false;

    const canScrollInside = (target: EventTarget | null, dy: number) => {
      if (!(target instanceof Element)) return false;
      for (let node: Element | null = target; node && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (!/(auto|scroll)/.test(style.overflowY) || node.scrollHeight <= node.clientHeight + 1) continue;
        if (dy > 0 ? node.scrollTop + node.clientHeight < node.scrollHeight - 1 : node.scrollTop > 0) return true;
      }
      return false;
    };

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
      go(currentIndex() + (wheelAcc > 0 ? 1 : -1));
    };

    const onKey = (event: KeyboardEvent) => {
      // Keys belong to the start screen's buttons while it's open.
      if (gateRef.current) return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || event.metaKey || event.ctrlKey || event.altKey) return;
      const next = ["ArrowDown", "PageDown", "ArrowRight", " "].includes(event.key);
      const prev = ["ArrowUp", "PageUp", "ArrowLeft"].includes(event.key) || (event.key === " " && event.shiftKey);
      if (event.key === "Home") go(0);
      else if (event.key === "End") go(defs.length - 1);
      else if (prev) go(currentIndex() - 1);
      else if (next) go(currentIndex() + 1);
      else return;
      event.preventDefault();
    };

    // Touch and mouse: tap/click the right half = next, the left half = back;
    // press and hold = pause (while held). Touch also swipes: up/left = next.
    const isInteractive = (target: EventTarget | null) => {
      const el = target instanceof Element ? target : null;
      return Boolean(el?.closest(INTERACTIVE) || el?.closest(".w-topbar, .w-gate, .w-menu, .w-toast, .w-dialog, .w-dialog-backdrop"));
    };
    const bySide = (x: number) => (x < window.innerWidth / 2 ? -1 : 1);
    // Phones follow a tap with emulated mouse events; ignore those.
    let lastTouch = 0;
    let touch: { x: number; y: number; t: number; interactive: boolean; timer: number } | null = null;
    const onTouchStart = (event: TouchEvent) => {
      lastTouch = performance.now();
      if (event.touches.length !== 1) return;
      const t = event.touches[0];
      const interactive = isInteractive(event.target);
      const timer = window.setTimeout(() => {
        holding.current = true;
      }, HOLD_MS);
      touch = { x: t.clientX, y: t.clientY, t: performance.now(), interactive, timer };
    };
    const onTouchEnd = (event: TouchEvent) => {
      lastTouch = performance.now();
      const start = touch;
      touch = null;
      if (!start) return;
      window.clearTimeout(start.timer);
      const wasHolding = holding.current;
      holding.current = false;
      const t = event.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (Math.abs(dy) > 50 && Math.abs(dy) > Math.abs(dx)) {
        if (!canScrollInside(event.target, -dy)) go(currentIndex() + (dy < 0 ? 1 : -1));
        return;
      }
      if (Math.abs(dx) > 50) {
        go(currentIndex() + (dx < 0 ? 1 : -1));
        return;
      }
      if (wasHolding || start.interactive || Math.hypot(dx, dy) > 12) return;
      go(currentIndex() + bySide(t.clientX));
    };

    let mouse: { x: number; y: number; interactive: boolean; timer: number } | null = null;
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0 || performance.now() - lastTouch < 1000) return;
      const interactive = isInteractive(event.target);
      const timer = window.setTimeout(() => {
        holding.current = true;
      }, HOLD_MS);
      mouse = { x: event.clientX, y: event.clientY, interactive, timer };
    };
    const onMouseUp = (event: MouseEvent) => {
      const start = mouse;
      mouse = null;
      if (!start) return;
      window.clearTimeout(start.timer);
      const wasHolding = holding.current;
      holding.current = false;
      if (wasHolding || start.interactive || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) return;
      // Don't turn the page when the click ends a text selection.
      if (window.getSelection()?.toString()) return;
      go(currentIndex() + bySide(event.clientX));
    };
    const onTouchCancel = () => {
      if (touch) window.clearTimeout(touch.timer);
      touch = null;
      holding.current = false;
    };

    const onResize = () => {
      progressRef.current = activeRef.current;
      render();
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchCancel, { passive: true });
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchCancel);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("resize", onResize);
      if (tween.current) cancelAnimationFrame(tween.current.frame);
    };
  }, [deck, defs.length, go, currentIndex, render]);

  // New data (e.g. another period): stay on the same story, no restart.
  useLayoutEffect(() => {
    if (defsRef.current === defs) return;
    defsRef.current = defs;
    const found = defs.findIndex((def) => def.id === activeIdRef.current);
    const index = found >= 0 ? found : Math.min(activeRef.current, defs.length - 1);
    if (tween.current) {
      cancelAnimationFrame(tween.current.frame);
      tween.current = null;
    }
    progressRef.current = index;
    activeRef.current = index;
    activeIdRef.current = defs[index]?.id ?? activeIdRef.current;
    setActive(index);
    if (!gateRef.current) setSeen(new Set([index]));
    render();
  }, [defs, render]);

  /* ---- deck: stories move on by themselves; the active bar fills ---- */
  useEffect(() => {
    if (!deck) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(100, now - last);
      last = now;
      const index = activeRef.current;
      const def = defs[index];
      // During a move the bars already show the story being moved to, so the
      // one being left doesn't flash empty first.
      const barIndex = tween.current?.target ?? index;
      const isLast = index >= defs.length - 1;
      const duration = STORY_MS[def?.id ?? ""] ?? DEFAULT_STORY_MS;
      const running =
        autoplay && !gateRef.current && !isLast && !tween.current && !holding.current && document.visibilityState === "visible";
      if (running) elapsed.current += dt;
      bars.current.forEach((bar, i) => {
        if (!bar) return;
        const fill =
          i < barIndex ? 1 : i > barIndex ? 0 : barIndex >= defs.length - 1 ? 1 : tween.current ? 0 : Math.min(1, elapsed.current / duration);
        bar.style.transform = `scaleX(${fill.toFixed(4)})`;
      });
      if (running && elapsed.current >= duration) {
        elapsed.current = 0;
        go(index + 1);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [deck, defs, autoplay, go]);

  // Using a control inside a story (a filter, a toggle) pauses the autoplay.
  useEffect(() => {
    if (!deck) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(".w-deck-stage") && target.closest("button, select, input, a, .w-heat, .w-bars")) setAutoplay(false);
    };
    window.addEventListener("pointerdown", onPointer, { capture: true });
    return () => window.removeEventListener("pointerdown", onPointer, { capture: true });
  }, [deck]);

  const begin = (withSound: boolean) => {
    requestSound(withSound);
    elapsed.current = 0;
    setGate(false);
    gateRef.current = false;
    setSeen((current) => (current.has(activeRef.current) ? current : new Set([...current, activeRef.current])));
  };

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
                <SceneBackdrop id={def.background} palette={scenePalette(def.theme)} center={anchors[i]} />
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
      {gate ? (
        <div className="w-gate" data-sound-gate role="dialog" aria-modal="true" aria-label={t("start.title")}>
          <div className="w-gate-card">
            <LogoMark className="h-14 w-14" />
            <p className="w-display w-display-md">{t("start.title")}</p>
            <button
              type="button"
              className="w-pill w-pill-solid h-14 w-full justify-center text-base"
              autoFocus
              onClick={() => begin(true)}
            >
              <span className="w-sound-bars" aria-hidden="true" data-on="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              {t("start.withSound")}
            </button>
            <button type="button" className="w-gate-quiet" onClick={() => begin(false)}>
              {t("start.withoutSound")}
            </button>
            {calmMotion() || systemPrefersReducedMotion() ? (
              <button
                type="button"
                className="w-gate-quiet"
                onClick={() => {
                  setCalmMotion(!calmMotion());
                  window.location.reload();
                }}
              >
                {calmMotion() ? t("start.fullMotion") : t("start.calmMotion")}
              </button>
            ) : null}
          </div>
        </div>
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
            {deck ? (
              <button
                type="button"
                className="w-pill w-autoplay"
                aria-pressed={autoplay}
                aria-label={autoplay ? t("player.pause") : t("player.play")}
                title={autoplay ? t("player.pause") : t("player.play")}
                onClick={() => {
                  elapsed.current = autoplay ? elapsed.current : 0;
                  setAutoplay((value) => !value);
                }}
              >
                {autoplay ? (
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                    <rect x="3.5" y="3" width="3" height="10" rx="1" fill="currentColor" />
                    <rect x="9.5" y="3" width="3" height="10" rx="1" fill="currentColor" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                    <path d="M5 3.2v9.6a.6.6 0 0 0 .9.5l7.6-4.8a.6.6 0 0 0 0-1L5.9 2.7a.6.6 0 0 0-.9.5Z" fill="currentColor" />
                  </svg>
                )}
              </button>
            ) : null}
            {instant ? null : <SoundButton data={data} storyId={current?.id ?? "intro"} />}
            {actions}
          </div>
        </div>
        <nav className="w-progress" aria-label={t("player.stories")}>
          {defs.map((def, i) => (
            <button
              key={def.id}
              type="button"
              title={def.label}
              aria-label={def.label}
              aria-current={i === active ? "step" : undefined}
              data-state={i < active ? "done" : i === active ? "active" : "todo"}
              data-deck={deck ? "true" : undefined}
              onClick={() => jump(i)}
            >
              <span
                ref={(node) => {
                  bars.current[i] = node;
                }}
              />
            </button>
          ))}
        </nav>
      </header>
      {deck ? (
        <>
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
