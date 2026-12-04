import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SharePayload } from "@shared/shareData";
import { createSoundtrack, songFromPayload, type Soundtrack } from "./soundtrack";
import { t } from "../i18n";

const PREF_KEY = "aiw-sound";

/** On unless the user turned it off. */
const readPref = () => {
  try {
    return localStorage.getItem(PREF_KEY) !== "0";
  } catch {
    return true;
  }
};

const writePref = (on: boolean) => {
  try {
    localStorage.setItem(PREF_KEY, on ? "1" : "0");
  } catch {
    // Not persisted; still works for this visit.
  }
};

/** Ask the soundtrack to start or stop from a click elsewhere (the start screen). */
export const requestSound = (on: boolean) => window.dispatchEvent(new CustomEvent("aiw:sound", { detail: { on } }));

// A short silent WAV. Playing it from the tap moves iOS into "playback" audio,
// so Web Audio isn't muted by the ringer switch.
const SILENT_WAV =
  "data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";
let unlocked = false;
const unlockPlayback = () => {
  if (unlocked) return;
  unlocked = true;
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
  } catch {
    // Not supported.
  }
  try {
    const element = new Audio(SILENT_WAV);
    element.loop = true;
    element.volume = 0;
    element.setAttribute("playsinline", "");
    void element.play().catch(() => undefined);
  } catch {
    // Not needed elsewhere.
  }
};

/**
 * Music toggle for the top bar. Music is on by default, but browsers only allow
 * sound after a click or key press, so it starts on the first one.
 */
export const SoundButton = ({ data, storyId }: { data: SharePayload; storyId: string }) => {
  const song = useMemo(() => songFromPayload(data), [data]);
  const track = useRef<Soundtrack | null>(null);
  const storyRef = useRef(storyId);
  const [wanted, setWanted] = useState(readPref);
  const [playing, setPlaying] = useState(false);

  const ensure = useCallback(() => {
    track.current ??= createSoundtrack(song, storyRef.current);
    return track.current;
  }, [song]);

  const start = useCallback(async (fromGesture = false) => {
    if (fromGesture) unlockPlayback();
    const track = ensure();
    if (!track) return;
    track.setSection(storyRef.current);
    try {
      await track.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  }, [ensure]);

  useEffect(() => {
    storyRef.current = storyId;
    track.current?.setSection(storyId);
  }, [storyId]);

  // Try right away (allowed where the page already has user activation, e.g.
  // a page opened from a click); otherwise the first click or key press starts it.
  useEffect(() => {
    if (wanted) void start();
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Start with the first gesture anywhere except this button.
  useEffect(() => {
    if (!wanted || playing) return;
    const onGesture = (event: Event) => {
      if (event.target instanceof Element && event.target.closest("[data-sound-button], [data-sound-gate]")) return;
      void start(true);
    };
    window.addEventListener("pointerdown", onGesture, { capture: true });
    window.addEventListener("keydown", onGesture, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", onGesture, { capture: true });
      window.removeEventListener("keydown", onGesture, { capture: true });
    };
  }, [wanted, playing, start]);

  // The start screen turns sound on or off from its own buttons.
  useEffect(() => {
    const onRequest = (event: Event) => {
      const on = (event as CustomEvent<{ on: boolean }>).detail?.on;
      if (on) {
        setWanted(true);
        writePref(true);
        void start(true);
      } else {
        track.current?.pause();
        setPlaying(false);
        setWanted(false);
        writePref(false);
      }
    };
    window.addEventListener("aiw:sound", onRequest);
    return () => window.removeEventListener("aiw:sound", onRequest);
  }, [start]);

  useEffect(
    () => () => {
      track.current?.dispose();
      track.current = null;
    },
    [],
  );

  const toggle = () => {
    if (playing) {
      track.current?.pause();
      setPlaying(false);
      setWanted(false);
      writePref(false);
    } else {
      setWanted(true);
      writePref(true);
      void start(true);
    }
  };

  return (
    <button
      type="button"
      data-sound-button
      className="w-pill w-sound"
      data-playing={playing ? "true" : wanted ? "waiting" : "false"}
      aria-pressed={playing}
      aria-label={playing ? t("player.mute") : t("player.unmute")}
      title={playing ? t("player.mute") : t("player.unmute")}
      onClick={toggle}
    >
      <span className="w-sound-bars" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
    </button>
  );
};
