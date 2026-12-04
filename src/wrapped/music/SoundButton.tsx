import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SharePayload } from "@shared/shareData";
import { createSoundtrack, songFromPayload, type Soundtrack } from "./soundtrack";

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

  const start = useCallback(async () => {
    const t = ensure();
    if (!t) return;
    t.setSection(storyRef.current);
    try {
      await t.play();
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
      if (event.target instanceof Element && event.target.closest("[data-sound-button]")) return;
      void start();
    };
    window.addEventListener("pointerdown", onGesture, { capture: true });
    window.addEventListener("keydown", onGesture, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", onGesture, { capture: true });
      window.removeEventListener("keydown", onGesture, { capture: true });
    };
  }, [wanted, playing, start]);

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
      void start();
    }
  };

  return (
    <button
      type="button"
      data-sound-button
      className="w-pill w-sound"
      data-playing={playing ? "true" : wanted ? "waiting" : "false"}
      aria-pressed={playing}
      aria-label={playing ? "Mute music" : "Play music"}
      title={playing ? "Mute music" : "Play music"}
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
