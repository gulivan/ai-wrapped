// The wrapped's soundtrack: one song in one key and tempo (picked from the
// user's stats), with a section per story. Sections change on the next beat,
// the melody's contour follows the user's daily activity, and energy builds
// toward the summary.

import type { SharePayload } from "@shared/shareData";
import { drum, isSustained, makeChain, voice, whoosh, type DrumId, type Instrument, type MixChain } from "./engine";

type ChordType = "M" | "m" | "7" | "maj7" | "m7" | "sus2" | "sus4" | "add9";
type Chord = [degree: number, type: ChordType];

const INTERVALS: Record<ChordType, number[]> = {
  M: [0, 4, 7],
  m: [0, 3, 7],
  "7": [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  add9: [0, 4, 7, 14],
};

// Progressions in the song's (major) key, as semitone offsets from the tonic.
const PROGRESSIONS = {
  dreamy: [[0, "maj7"], [5, "maj7"]],
  lullaby: [[0, "add9"], [9, "m7"], [5, "maj7"], [7, "sus4"]],
  campfire: [[0, "M"], [7, "M"], [9, "m"], [5, "M"]],
  lightSad: [[9, "m"], [5, "M"], [0, "M"], [7, "M"]],
  rise: [[5, "maj7"], [7, "M"], [9, "m7"], [9, "m7"]],
  jazz: [[2, "m7"], [7, "7"], [0, "maj7"], [0, "maj7"]],
  nostalgia: [[0, "M"], [7, "M"], [9, "m"], [4, "m"], [5, "M"], [0, "M"], [5, "M"], [7, "M"]],
  night: [[9, "m7"], [5, "maj7"], [2, "m7"], [7, "sus4"]],
} satisfies Record<string, Chord[]>;

// 16-step drum patterns: kick, snare, hat, clap.
const BEATS = {
  none: ["", "", "", ""],
  lofi: ["x.....x...x.....", "....x.......x...", "x.xxx.x.x.xxx.x.", "................"],
  hiphop: ["x......x..x.....", "....x.......x...", "x.x.x.x.x.x.x.xx", "............x..."],
  house: ["x...x...x...x...", "................", "..x...x...x...x.", "....x.......x..."],
  bossa: ["x..x....x..x....", "...............x", "x.xxx.xxx.xxx.xx", "................"],
  hats: ["................", "................", "x.x.x.x.x.x.x.x.", "................"],
} satisfies Record<string, string[]>;

type ChordStyle = "block" | "arp" | "strum" | "pad";

interface Section {
  chords: Chord[];
  inst: Instrument;
  style: ChordStyle;
  beat: keyof typeof BEATS;
  melody: Instrument | null;
  /** 0..1: how busy the melody is. */
  density: number;
}

/** Story id -> section. Quiet start, builds through the middle, full at the end. */
const SECTIONS: Record<string, Section> = {
  intro: { chords: PROGRESSIONS.dreamy, inst: "pad", style: "pad", beat: "none", melody: "kalimba", density: 0.25 },
  time: { chords: PROGRESSIONS.lullaby, inst: "epiano", style: "block", beat: "lofi", melody: "kalimba", density: 0.35 },
  models: { chords: PROGRESSIONS.campfire, inst: "piano", style: "arp", beat: "hiphop", melody: null, density: 0 },
  agents: { chords: PROGRESSIONS.rise, inst: "guitar", style: "strum", beat: "house", melody: "flute", density: 0.45 },
  activity: { chords: PROGRESSIONS.nostalgia, inst: "epiano", style: "arp", beat: "lofi", melody: "kalimba", density: 0.6 },
  cost: { chords: PROGRESSIONS.jazz, inst: "epiano", style: "strum", beat: "bossa", melody: null, density: 0 },
  repos: { chords: PROGRESSIONS.lightSad, inst: "piano", style: "arp", beat: "hiphop", melody: "flute", density: 0.3 },
  hours: { chords: PROGRESSIONS.night, inst: "pad", style: "pad", beat: "hats", melody: "kalimba", density: 0.4 },
  outro: { chords: PROGRESSIONS.campfire, inst: "piano", style: "block", beat: "house", melody: "kalimba", density: 0.7 },
};

const MAJOR_PENTATONIC = [0, 2, 4, 7, 9];
/** Keys that sit well for these voices (C, D, E♭, F, G, A, B♭). */
const KEYS = [0, 2, 3, 5, 7, 9, 10];

const hash = (value: string) => {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
};

const rng = (seed: number) => {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export interface Song {
  key: number;
  bpm: number;
  /** 0..1 per point: the melody's shape (the user's daily activity). */
  contour: number[];
  seed: number;
}

/** Same stats, same song. */
export const songFromPayload = (data: SharePayload): Song => {
  const seed = hash(`${data.totalSessions}:${Math.round(data.totalTokens)}:${data.dateFrom}`);
  const coverage = data.dateSpanDays > 0 ? data.activeDays / data.dateSpanDays : 0.5;
  const bpm = Math.round(80 + coverage * 14);
  const tokens = data.timeline.map((point) => point.tokens);
  const max = Math.max(1, ...tokens);
  // Resample to 64 points, smoothed a little so the tune doesn't jump around.
  const contour: number[] = [];
  const n = 64;
  for (let i = 0; i < n; i += 1) {
    if (tokens.length === 0) {
      contour.push(0.5 + 0.35 * Math.sin(i / 3));
      continue;
    }
    const a = Math.floor((i / n) * tokens.length);
    const b = Math.max(a + 1, Math.floor(((i + 1) / n) * tokens.length));
    let sum = 0;
    for (let k = a; k < b; k += 1) sum += tokens[Math.min(k, tokens.length - 1)];
    contour.push(Math.sqrt(sum / (b - a) / max));
  }
  return { key: KEYS[seed % KEYS.length], bpm, contour, seed };
};

const chordNotes = (key: number, [degree, type]: Chord) => {
  let root = 60 + ((key + degree) % 12);
  if (root >= 67) root -= 12;
  return INTERVALS[type].map((i) => root + i);
};

export interface Soundtrack {
  /** Story to follow; takes effect on the next bar. */
  setSection(id: string): void;
  /** Fade in (call from a click or key press: browsers need a gesture). */
  play(): Promise<void>;
  /** Fade out and pause. */
  pause(): void;
  dispose(): void;
}

const VOLUME = 0.55;

/**
 * Step sequencer: call `step(ch, t)` once per 16th note. Section changes wait
 * for the next bar. Works with any (also offline) audio context.
 */
export const createSequencer = (song: Song, firstSection: string) => {
  let section = SECTIONS[firstSection] ?? SECTIONS.intro;
  let pending: Section | null = null;
  let step = 0;
  let sectionBar = 0;
  let songBar = 0;
  const stepDur = 60 / song.bpm / 4;
  const scale = (() => {
    const notes: number[] = [];
    for (let octave = 0; octave < 2; octave += 1) for (const s of MAJOR_PENTATONIC) notes.push(72 + song.key + s + octave * 12 - 12);
    return notes.filter((m) => m >= 64 && m <= 88);
  })();
  let melodyPlan: Array<{ at: number; midi: number; len: number }> = [];
  const planMelody = (chord: number[]) => {
    melodyPlan = [];
    if (!section.melody || section.density <= 0) return;
    const random = rng(song.seed + songBar * 7919);
    const onsets: number[] = [];
    for (let s = 0; s < 16; s += 2) {
      const strong = s % 8 === 0;
      if (random() < (strong ? 0.55 + section.density * 0.4 : section.density * 0.75)) onsets.push(s);
    }
    if (onsets.length === 0) onsets.push(0);
    const tones = chord.map((m) => m % 12);
    onsets.forEach((at, i) => {
      const c = song.contour[(songBar * 4 + Math.floor(at / 4)) % song.contour.length];
      let idx = Math.round(c * (scale.length - 1));
      let midi = scale[Math.max(0, Math.min(scale.length - 1, idx))];
      // Strong beats land on a chord tone.
      if (at % 8 === 0) {
        for (let d = 0; d < scale.length; d += 1) {
          const up = scale[Math.min(scale.length - 1, idx + d)];
          const down = scale[Math.max(0, idx - d)];
          if (tones.includes(up % 12)) {
            midi = up;
            break;
          }
          if (tones.includes(down % 12)) {
            midi = down;
            break;
          }
        }
        idx = scale.indexOf(midi);
      }
      const next = onsets[i + 1] ?? 16;
      melodyPlan.push({ at, midi, len: next - at });
    });
  };

  const scheduleStep = (ch: MixChain, t: number) => {
    // A slide change lands on the next beat (not the next bar): the new
    // section starts its first bar right there, with a whoosh and a cymbal.
    if (pending && step % 4 === 0) {
      section = pending;
      pending = null;
      sectionBar = 0;
      step = 0;
      whoosh(ch, Math.max(0, t - 0.35), 0.75);
      drum(ch, "crash", t, 0.9);
      drum(ch, "kick", t, 0.8);
    }
    const s = step % 16;
    const chord = section.chords[sectionBar % section.chords.length];
    const notes = chordNotes(song.key, chord);
    if (s === 0) planMelody(notes);

    // Drums
    const pattern = BEATS[section.beat];
    (["kick", "snare", "hat", "clap"] as DrumId[]).forEach((id, i) => {
      if (pattern[i]?.[s] === "x") drum(ch as MixChain, id, t, s % 4 === 0 ? 0.9 : 0.7);
    });

    // Bass on the bar.
    if (s === 0) voice(ch, section.inst === "pad" ? "pad" : "piano", notes[0] - 12, t, stepDur * 16 * 0.95, 0.55);

    // Chords
    const inst = section.inst;
    if (section.style === "pad") {
      if (s === 0) notes.forEach((m) => voice(ch as MixChain, inst, m, t, stepDur * 16, 0.5));
    } else if (section.style === "block") {
      if (s === 0) notes.forEach((m) => voice(ch as MixChain, inst, m, t, stepDur * (isSustained(inst) ? 16 : 8) * 0.97, 0.42));
      else if (s === 8 && !isSustained(inst)) notes.forEach((m) => voice(ch as MixChain, inst, m, t, stepDur * 8 * 0.9, 0.3));
    } else if (section.style === "arp") {
      if (s % 2 === 0) {
        const seq = [...notes, notes[1] + 12, notes[2] + 12, notes[1] + 12];
        voice(ch, inst, seq[(s / 2) % seq.length], t, stepDur * 4, 0.4);
      }
    } else if (s % 4 === 2) {
      notes.forEach((m, i) => voice(ch as MixChain, inst, m, t + i * 0.012, stepDur * 1.6, 0.32));
    }

    // Melody
    if (section.melody) {
      for (const note of melodyPlan) {
        if (note.at === s) voice(ch, section.melody, note.midi, t, stepDur * note.len * (isSustained(section.melody) ? 1 : 0.95), 0.5);
      }
    }

    step += 1;
    if (step % 16 === 0) {
      sectionBar += 1;
      songBar += 1;
    }
  };

  return {
    stepDur,
    step: scheduleStep,
    setSection(id: string) {
      const next = SECTIONS[id];
      if (next && next !== section) pending = next;
    },
    /** Restart on a fresh bar (and apply a waiting section now). */
    restart() {
      if (pending) {
        section = pending;
        pending = null;
      }
      step = 0;
      sectionBar = 0;
    },
  };
};

export const createSoundtrack = (song: Song, firstSection: string): Soundtrack | null => {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  let ac: AudioContext | null = null;
  let ch: MixChain | null = null;
  let timer = 0;
  let playing = false;
  let nextTime = 0;
  const seq = createSequencer(song, firstSection);

  const tick = () => {
    if (!ac) return;
    while (ch && nextTime < ac.currentTime + 0.12) {
      seq.step(ch, nextTime);
      nextTime += seq.stepDur;
    }
  };

  const onVisibility = () => {
    if (!ac || !playing) return;
    if (document.visibilityState === "hidden") void ac.suspend();
    else void ac.resume();
  };
  document.addEventListener("visibilitychange", onVisibility);

  return {
    setSection(id) {
      seq.setSection(id);
    },
    async play() {
      if (!ac) {
        try {
          ac = new Ctor({ latencyHint: "playback" });
        } catch {
          ac = new Ctor();
        }
        ch = makeChain(ac);
      }
      if (ac.state !== "running") await ac.resume();
      if (!ch || playing) return;
      playing = true;
      const now = ac.currentTime;
      ch.master.gain.cancelScheduledValues(now);
      ch.master.gain.setValueAtTime(ch.master.gain.value, now);
      ch.master.gain.linearRampToValueAtTime(VOLUME, now + 1.2);
      // Start on a fresh bar.
      seq.restart();
      nextTime = now + 0.08;
      tick();
      timer = window.setInterval(tick, 25);
    },
    pause() {
      if (!ac || !ch || !playing) return;
      playing = false;
      window.clearInterval(timer);
      const now = ac.currentTime;
      ch.master.gain.cancelScheduledValues(now);
      ch.master.gain.setValueAtTime(ch.master.gain.value, now);
      ch.master.gain.linearRampToValueAtTime(0, now + 0.6);
      const context = ac;
      window.setTimeout(() => {
        if (!playing) void context.suspend();
      }, 800);
    },
    dispose() {
      playing = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      void ac?.close();
      ac = null;
      ch = null;
    },
  };
};
