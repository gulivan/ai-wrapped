// The wrapped's soundtrack: one key (picked from the user's stats) and a
// different genre per story: ambient, boom-bap, synthwave, rock, drum & bass,
// trap, house, dark ambient and a big anthem. Each style builds as it plays
// (layers come in bar by bar, fills every 4th bar), a story change lands on
// the next beat with an impact, and the melody's shape follows the user's
// daily activity.

import type { SharePayload } from "@shared/shareData";
import { makeChain, voice, whoosh, type Instrument, type MixChain } from "./engine";
import {
  acid,
  bass808,
  bell,
  drone,
  hit,
  pluck,
  powerChord,
  pumpAt,
  reese,
  riser,
  subBass,
  supersaw,
  type KitHit,
} from "./synths";

type ChordType = "M" | "m" | "7" | "maj7" | "m7" | "sus2" | "sus4" | "add9" | "5";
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
  "5": [0, 7, 12],
};

const MAJOR_PENTA = [0, 2, 4, 7, 9];
const MINOR_PENTA = [0, 3, 5, 7, 10];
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
  /** Kept for compatibility; each style sets its own tempo. */
  bpm: number;
  /** 0..1 per point: the melody's shape (the user's daily activity). */
  contour: number[];
  seed: number;
}

/** Same stats, same song. */
export const songFromPayload = (data: SharePayload): Song => {
  const seed = hash(`${data.totalSessions}:${Math.round(data.totalTokens)}:${data.dateFrom}`);
  const coverage = data.dateSpanDays > 0 ? data.activeDays / data.dateSpanDays : 0.5;
  const tokens = data.timeline.map((point) => point.tokens);
  const max = Math.max(1, ...tokens);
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
  return { key: KEYS[seed % KEYS.length], bpm: Math.round(80 + coverage * 14), contour, seed };
};

/* ---------------- styles ---------------- */

interface Ctx {
  ch: MixChain;
  /** Time of this 16th (swing applied). */
  t: number;
  /** Length of a 16th in seconds. */
  sd: number;
  /** Step in the bar, 0..15. */
  s: number;
  /** Bars since this style started. */
  bar: number;
  /** Current chord, around middle C. */
  chord: number[];
  /** Chord root an octave or two down, for bass. */
  low: number;
  /** Melody notes for this style's mode, around C5. */
  scale: number[];
  /** Seeded per bar. */
  rnd: () => number;
  /** 0..1, rises over the first bars. */
  energy: number;
  /** Last bar of every four. */
  fill: boolean;
  /** Melody notes planned for this bar: step -> [midi, length in steps]. */
  melody: Map<number, [number, number]>;
}

interface Style {
  bpm: number;
  swing?: number;
  minor: boolean;
  chords: Chord[];
  /** How busy the melody is (0 = none). */
  melody: number;
  /** Bars until full energy. */
  buildBars: number;
  play(c: Ctx): void;
}

const pattern = (p: string, s: number) => p[s % p.length] === "x";
const kit = (c: Ctx, type: KitHit, vel = 0.9, offset = 0) => hit(c.ch, type, c.t + offset, vel);
const lead = (c: Ctx, inst: Instrument, vel = 0.5) => {
  const note = c.melody.get(c.s);
  if (note) voice(c.ch, inst, note[0], c.t, c.sd * note[1] * 0.95, vel);
};

const STYLES: Record<string, Style> = {
  /* Intro: an ambient swell that slowly gains a pulse. */
  ambient: {
    bpm: 76,
    minor: false,
    chords: [
      [0, "maj7"],
      [5, "maj7"],
      [9, "m7"],
      [7, "sus4"],
    ],
    melody: 0.3,
    buildBars: 4,
    play(c) {
      if (c.s === 0) {
        drone(c.ch, [c.low + 12, c.low + 19], c.t, c.sd * 16 * 1.05, 0.8, c.energy);
        c.chord.forEach((m) => voice(c.ch, "pad", m + 12, c.t, c.sd * 16, 0.38));
        subBass(c.ch, c.low, c.t, c.sd * 15, 0.3);
      }
      if (c.bar >= 1) lead(c, "kalimba", 0.45);
      if (c.energy > 0.45 && (c.s === 0 || c.s === 10)) kit(c, "kick", 0.45);
      if (c.energy > 0.7 && c.s % 4 === 2) kit(c, "hat", 0.35);
    },
  },

  /* Time: boom-bap with swing, e-piano chords and a walking sub. */
  hiphop: {
    bpm: 90,
    swing: 0.16,
    minor: false,
    chords: [
      [0, "maj7"],
      [9, "m7"],
      [2, "m7"],
      [7, "7"],
    ],
    melody: 0.4,
    buildBars: 3,
    play(c) {
      const kick = c.bar % 2 === 0 ? "x......x.x......" : "x.x....x..x.....";
      if (pattern(kick, c.s)) {
        kit(c, "kick", 1);
        subBass(c.ch, c.low + (c.s === 10 ? 7 : 0), c.t, c.sd * 3, 0.8);
      }
      if (c.s === 4 || c.s === 12) kit(c, "snare", 0.95);
      if (c.fill && c.s >= 13) kit(c, "snare", 0.5 + (c.s - 13) * 0.15);
      if (c.s % 2 === 0) kit(c, "hat", c.s % 4 === 0 ? 0.7 : 0.45);
      else if (c.energy > 0.6 && c.rnd() < 0.3) kit(c, "hat", 0.3);
      if (c.s === 0) c.chord.forEach((m) => voice(c.ch, "epiano", m, c.t, c.sd * 7, 0.42));
      if (c.s === 7 || c.s === 10) c.chord.forEach((m) => voice(c.ch, "epiano", m + 12, c.t, c.sd * 1.5, 0.22));
      if (c.bar >= 2) lead(c, "kalimba", 0.5);
    },
  },

  /* Models: synthwave: driving 8ths, gated snare, arpeggios, supersaw lead. */
  synthwave: {
    bpm: 104,
    minor: true,
    chords: [
      [0, "m"],
      [8, "M"],
      [3, "M"],
      [10, "M"],
    ],
    melody: 0.45,
    buildBars: 4,
    play(c) {
      if (c.s % 8 === 0) kit(c, "kick", 1);
      if (c.energy > 0.5 && c.s % 8 === 4) kit(c, "kick", 0.6);
      if (c.s === 4 || c.s === 12) kit(c, "snareRock", 0.9);
      if (c.s % 2 === 0) kit(c, "hat", 0.45);
      if (c.fill && c.s >= 12) kit(c, c.s % 2 ? "tomLo" : "tomHi", 0.8);
      if (c.s % 2 === 0) subBass(c.ch, c.low + (c.s % 4 === 2 ? 12 : 0), c.t, c.sd * 1.8, 0.65);
      const arp = [c.chord[0], c.chord[1], c.chord[2], c.chord[1] + 12];
      pluck(c.ch, arp[c.s % 4] + 12, c.t, c.sd * 1.5, 0.35 + 0.25 * c.energy);
      if (c.s === 0) c.chord.forEach((m) => voice(c.ch, "pad", m, c.t, c.sd * 16, 0.3));
      if (c.bar >= 3) {
        const note = c.melody.get(c.s);
        if (note) supersaw(c.ch, [note[0]], c.t, c.sd * note[1] * 0.95, 0.55);
      }
    },
  },

  /* Agents: rock: palm-muted chugs, open chords, live kit, tom fills. */
  rock: {
    bpm: 132,
    minor: false,
    chords: [
      [0, "5"],
      [7, "5"],
      [9, "5"],
      [5, "5"],
    ],
    melody: 0,
    buildBars: 2,
    play(c) {
      const root = 40 + ((c.chord[0] - 40) % 12 + 12) % 12;
      if (pattern(c.bar % 2 ? "x.....x.x.x....." : "x.....x.x.......", c.s)) kit(c, "kickRock", 1);
      if (c.s === 4 || c.s === 12) kit(c, "snareRock", 1);
      if (c.fill && c.s >= 8) {
        if (c.s < 12) kit(c, "snareRock", 0.5 + (c.s - 8) * 0.1);
        else kit(c, c.s < 14 ? "tomHi" : "tomLo", 0.9);
      } else if (c.s % 2 === 0) kit(c, c.energy > 0.6 ? "ride" : "hat", 0.6);
      if (c.s === 0 && c.bar % 2 === 0) kit(c, "crash", 0.8);
      if (c.s % 2 === 0) {
        const open = c.energy > 0.5 && (c.s === 0 || c.s === 6 || c.s === 8);
        powerChord(c.ch, root, c.t, open ? c.sd * (c.s === 0 ? 6 : 2) : c.sd, !open, 0.9);
        subBass(c.ch, root - 12, c.t, c.sd * 1.8, 0.7);
      }
    },
  },

  /* Activity: drum & bass: two-step breaks over a rolling reese. */
  dnb: {
    bpm: 172,
    minor: true,
    chords: [
      [0, "m7"],
      [8, "maj7"],
      [10, "M"],
      [7, "m"],
    ],
    melody: 0.25,
    buildBars: 4,
    play(c) {
      if (c.s === 0 || c.s === 10) kit(c, "kick", 1);
      if (c.s === 4 || c.s === 12) kit(c, "snare", 1);
      if (c.energy > 0.5 && (c.s === 7 || c.s === 15) && c.rnd() < 0.5) kit(c, "snare", 0.35);
      kit(c, "hat", c.s % 2 === 0 ? 0.5 : 0.25);
      if (c.fill && c.s >= 12) kit(c, "snare", 0.4 + (c.s - 12) * 0.15);
      if (c.s === 0) reese(c.ch, c.low, c.t, c.sd * 7.5, 0.9);
      if (c.s === 8) reese(c.ch, c.low + (c.bar % 2 ? 7 : 0), c.t, c.sd * 7.5, 0.9);
      if (c.s === 0) c.chord.forEach((m) => voice(c.ch, "pad", m + 12, c.t, c.sd * 16, 0.3));
      if (c.bar >= 2) {
        const note = c.melody.get(c.s);
        if (note) bell(c.ch, note[0], c.t, c.sd * note[1], 0.5);
      }
    },
  },

  /* Spend: trap: half-time claps, 808 slides, hi-hat rolls, dark bells. */
  trap: {
    bpm: 140,
    minor: true,
    chords: [
      [0, "m"],
      [5, "m"],
      [8, "M"],
      [7, "m"],
    ],
    melody: 0.5,
    buildBars: 2,
    play(c) {
      const kicks = c.bar % 2 ? "x......x..x....." : "x.........x..x..";
      if (pattern(kicks, c.s)) {
        kit(c, "kick808", 0.9);
        const slide = c.s > 0 && c.rnd() < 0.35;
        bass808(c.ch, c.low + (c.s === 13 ? 3 : 0), c.t, c.sd * 4, 0.9, slide ? c.low + 12 : undefined);
      }
      if (c.s === 8) kit(c, "clap", 1);
      if (c.s === 8 && c.energy > 0.5) kit(c, "snare", 0.5);
      // Hats: 8ths with random triplet rolls.
      if (c.s % 2 === 0) {
        if (c.energy > 0.4 && c.rnd() < 0.22) {
          for (let k = 0; k < 3; k += 1) kit(c, "hat", 0.35 + k * 0.1, (k * c.sd * 2) / 3);
        } else kit(c, "hat", 0.55);
      }
      if (c.energy > 0.7 && c.s === 14 && c.rnd() < 0.5) kit(c, "openHat", 0.5);
      if (c.s === 0) c.chord.forEach((m) => voice(c.ch, "pad", m, c.t, c.sd * 16, 0.26));
      const note = c.melody.get(c.s);
      if (note) bell(c.ch, note[0], c.t, c.sd * note[1], 0.55);
    },
  },

  /* Repos: house: four on the floor, pumping, acid line, stabs, a build. */
  house: {
    bpm: 124,
    minor: true,
    chords: [
      [0, "m7"],
      [0, "m7"],
      [8, "maj7"],
      [10, "7"],
    ],
    melody: 0,
    buildBars: 4,
    play(c) {
      const beat = c.sd * 4;
      if (c.s % 4 === 0) {
        kit(c, "kick", 1);
        pumpAt(c.ch, c.t, beat, 0.65);
      }
      if (c.s === 4 || c.s === 12) kit(c, "clap", 0.85);
      if (c.s % 4 === 2) kit(c, "openHat", 0.5);
      if (c.energy > 0.5 && c.s % 2 === 1) kit(c, "hat", 0.3);
      // Acid: a fixed 16-step riff per bar pair; the filter opens as it builds.
      const riff = c.bar % 2 ? "x.xx.x.xx.x.x.xx" : "x..x.xx.x..x.x.x";
      if (pattern(riff, c.s)) {
        const up = c.s % 5 === 3 ? 12 : c.s % 7 === 5 ? 7 : 0;
        acid(c.ch, c.low + 12 + up, c.t, c.sd * 0.9, 500 + 1600 * c.energy, c.s % 4 === 3);
      }
      if (c.bar >= 2 && (c.s === 3 || c.s === 6 || c.s === 10)) supersaw(c.ch, c.chord.map((m) => m + 12), c.t, c.sd * 1.2, 0.5);
      if (c.fill && c.s === 0) riser(c.ch, c.t, c.sd * 16, 0.6);
      if (c.fill && c.s >= 12) kit(c, "clap", 0.4 + (c.s - 12) * 0.12);
    },
  },

  /* Hours: dark ambient: drones, distant booms, a slow heartbeat. */
  dark: {
    bpm: 66,
    minor: true,
    chords: [
      [0, "m"],
      [8, "M"],
      [5, "m"],
      [7, "sus4"],
    ],
    melody: 0.2,
    buildBars: 4,
    play(c) {
      if (c.s === 0) {
        drone(c.ch, [c.low, c.low + 7, c.chord[1]], c.t, c.sd * 16 * 1.05, 1, 0.3 + 0.4 * c.energy);
        subBass(c.ch, c.low - 12, c.t, c.sd * 15, 0.3);
        if (c.bar % 2 === 0) kit(c, "boom", 0.65);
      }
      if (c.energy > 0.4 && (c.s === 0 || c.s === 3)) kit(c, "kick", 0.55);
      if (c.s % 4 === 2 && c.rnd() < 0.5) kit(c, "rim", 0.35);
      const note = c.melody.get(c.s);
      if (note) bell(c.ch, note[0] - 12, c.t, c.sd * note[1], 0.45);
    },
  },

  /* Summary: the anthem: everything at once. */
  anthem: {
    bpm: 122,
    minor: false,
    chords: [
      [0, "add9"],
      [7, "M"],
      [9, "m7"],
      [5, "maj7"],
    ],
    melody: 0.65,
    buildBars: 4,
    play(c) {
      const beat = c.sd * 4;
      const four = c.energy > 0.5;
      if (four ? c.s % 4 === 0 : c.s % 8 === 0) {
        kit(c, "kickRock", 1);
        if (four) pumpAt(c.ch, c.t, beat, 0.4);
      }
      if (c.s === 4 || c.s === 12) kit(c, "snareRock", 0.95);
      if (c.s % 2 === 0) kit(c, "hat", 0.45);
      if (c.s % 4 === 2) kit(c, "openHat", 0.35);
      if (c.s === 0 && c.bar % 2 === 0) kit(c, "crash", 0.9);
      if (c.fill && c.s >= 12) kit(c, c.s % 2 ? "tomLo" : "tomHi", 0.9);
      if (c.s === 0) supersaw(c.ch, c.chord, c.t, c.sd * 15.5, 0.55, 0.7);
      if (c.s % 2 === 0) subBass(c.ch, c.low, c.t, c.sd * 1.8, 0.7);
      if (c.bar >= 2 && c.s % 2 === 0) powerChord(c.ch, 40 + ((c.chord[0] - 40) % 12 + 12) % 12, c.t, c.sd, true, 0.6);
      lead(c, "kalimba", 0.55);
      if (c.bar >= 1) {
        const note = c.melody.get(c.s);
        if (note) supersaw(c.ch, [note[0]], c.t, c.sd * note[1] * 0.9, 0.4);
      }
    },
  },
};

/** Story -> genre. */
const STORY_STYLE: Record<string, string> = {
  intro: "ambient",
  time: "hiphop",
  prompts: "house",
  models: "synthwave",
  agents: "rock",
  cloud: "synthwave",
  activity: "dnb",
  cost: "trap",
  repos: "house",
  hours: "dark",
  topics: "synthwave",
  highlights: "anthem",
  archetype: "ambient",
  outro: "anthem",
};

const styleFor = (id: string) => STYLES[STORY_STYLE[id] ?? "ambient"] ?? STYLES.ambient;

const chordNotes = (tonic: number, [degree, type]: Chord) => {
  let root = 60 + ((tonic + degree) % 12);
  if (root >= 67) root -= 12;
  return INTERVALS[type].map((i) => root + i);
};

/**
 * Step sequencer: call `step(ch, t)` once per 16th, then advance by
 * `stepDur()`. Story changes land on the next beat. Works with any (also
 * offline) audio context.
 */
export const createSequencer = (song: Song, firstSection: string) => {
  let style = styleFor(firstSection);
  let pending: Style | null = null;
  let step = 0;
  let bar = 0;
  let songBar = 0;
  let melody = new Map<number, [number, number]>();
  let barRandom = rng(song.seed);

  const tonic = () => (style.minor ? (song.key + 9) % 12 : song.key);
  const scale = () => {
    const mode = style.minor ? MINOR_PENTA : MAJOR_PENTA;
    const notes: number[] = [];
    for (let octave = 0; octave < 3; octave += 1) for (const s of mode) notes.push(60 + tonic() + s + octave * 12);
    return notes.filter((m) => m >= 69 && m <= 91);
  };

  const planMelody = (chord: number[]) => {
    melody = new Map();
    if (style.melody <= 0) return;
    const notes = scale();
    const random = rng(song.seed + songBar * 7919);
    const onsets: number[] = [];
    for (let s = 0; s < 16; s += 2) {
      const strong = s % 8 === 0;
      if (random() < (strong ? 0.55 + style.melody * 0.4 : style.melody * 0.8)) onsets.push(s);
    }
    if (onsets.length === 0) onsets.push(0);
    const tones = chord.map((m) => m % 12);
    onsets.forEach((at, i) => {
      const c = song.contour[(songBar * 4 + Math.floor(at / 4)) % song.contour.length];
      const idx = Math.round(c * (notes.length - 1));
      let midi = notes[Math.max(0, Math.min(notes.length - 1, idx))];
      // Strong beats land on a chord tone.
      if (at % 8 === 0) {
        for (let d = 0; d < notes.length; d += 1) {
          const up = notes[Math.min(notes.length - 1, idx + d)];
          const down = notes[Math.max(0, idx - d)];
          if (tones.includes(up % 12)) {
            midi = up;
            break;
          }
          if (tones.includes(down % 12)) {
            midi = down;
            break;
          }
        }
      }
      melody.set(at, [midi, (onsets[i + 1] ?? 16) - at]);
    });
  };

  const stepDur = () => 60 / style.bpm / 4;

  const scheduleStep = (ch: MixChain, t: number) => {
    // A story change lands on the next beat with an impact.
    if (pending && step % 4 === 0) {
      style = pending;
      pending = null;
      bar = 0;
      step = 0;
      ch.pump.gain.cancelScheduledValues(t);
      ch.pump.gain.setValueAtTime(1, t);
      whoosh(ch, Math.max(0, t - 0.35), 0.75);
      hit(ch, "crash", t, 0.8);
      hit(ch, "boom", t, 0.7);
    }
    const s = step % 16;
    const chord = chordNotes(tonic(), style.chords[bar % style.chords.length]);
    if (s === 0) {
      barRandom = rng(song.seed + songBar * 104729 + bar);
      planMelody(chord);
    }
    const sd = stepDur();
    const swing = style.swing && s % 2 === 1 ? style.swing * sd : 0;
    let low = chord[0] - 24;
    while (low < 33) low += 12;
    style.play({
      ch,
      t: t + swing,
      sd,
      s,
      bar,
      chord,
      low,
      scale: scale(),
      rnd: barRandom,
      energy: Math.min(1, (bar + s / 16) / style.buildBars),
      fill: bar % 4 === 3,
      melody,
    });
    step += 1;
    if (step % 16 === 0) {
      bar += 1;
      songBar += 1;
    }
  };

  return {
    stepDur,
    step: scheduleStep,
    setSection(id: string) {
      const next = styleFor(id);
      if (next !== style) pending = next;
    },
    /** Restart on a fresh bar (and apply a waiting section now). */
    restart() {
      if (pending) {
        style = pending;
        pending = null;
      }
      step = 0;
      bar = 0;
    },
  };
};

export interface Soundtrack {
  /** Story to follow; takes effect on the next beat. */
  setSection(id: string): void;
  /** Fade in (call from a click or key press: browsers need a gesture). */
  play(): Promise<void>;
  /** Fade out and pause. */
  pause(): void;
  dispose(): void;
}

const VOLUME = 0.45;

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
      nextTime += seq.stepDur();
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
