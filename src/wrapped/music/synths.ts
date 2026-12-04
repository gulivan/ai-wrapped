// Genre instruments for the soundtrack: basses (808, sub, acid, reese),
// distorted power chords, supersaw stabs, bells, drones, genre drum kits and
// risers. All synthesized with Web Audio; no samples.

import { mtof, noiseBuffer, type MixChain } from "./engine";

type Node = AudioScheduledSourceNode;

const end = (sources: Node[], t: number) => {
  for (const s of sources) {
    try {
      s.stop(t);
    } catch {
      // Already stopped.
    }
  }
};

const shaperCache = new WeakMap<BaseAudioContext, Map<number, Float32Array<ArrayBuffer>>>();
/** Tanh drive curve, cached per context and amount. */
const drive = (ac: BaseAudioContext, amount: number) => {
  let byAmount = shaperCache.get(ac);
  if (!byAmount) {
    byAmount = new Map();
    shaperCache.set(ac, byAmount);
  }
  let curve = byAmount.get(amount);
  if (!curve) {
    curve = new Float32Array(new ArrayBuffer(1024 * 4));
    for (let i = 0; i < curve.length; i += 1) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(amount * x) / Math.tanh(amount);
    }
    byAmount.set(amount, curve);
  }
  const shaper = ac.createWaveShaper();
  shaper.curve = curve;
  shaper.oversample = "2x";
  return shaper;
};

const noise = (ch: MixChain, t: number, dur: number) => {
  const n = ch.ac.createBufferSource();
  n.buffer = noiseBuffer(ch.ac);
  n.loop = true;
  n.start(t);
  n.stop(t + dur);
  return n;
};

/* ---------------- basses ---------------- */

/** Trap 808: sine with a pitch drop, long tail, optional glide from another note. */
export const bass808 = (ch: MixChain, midi: number, t: number, dur: number, vel = 0.9, from?: number) => {
  const { ac } = ch;
  const f = mtof(midi);
  const o = ac.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(f * 2.2, t);
  o.frequency.exponentialRampToValueAtTime(from ? mtof(from) : f, t + 0.04);
  if (from) o.frequency.exponentialRampToValueAtTime(f, t + 0.14);
  const sat = drive(ac, 2.2);
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vel * 0.6, t + 0.005);
  g.gain.setTargetAtTime(0, t + Math.max(0.05, dur - 0.08), 0.06);
  o.connect(sat);
  sat.connect(g);
  g.connect(ch.bass);
  o.start(t);
  end([o], t + dur + 0.5);
};

/** Clean sub (hip-hop, ambient): sine + a little triangle for small speakers. */
export const subBass = (ch: MixChain, midi: number, t: number, dur: number, vel = 0.8) => {
  const { ac } = ch;
  const f = mtof(midi);
  const o = ac.createOscillator();
  o.type = "sine";
  o.frequency.value = f;
  const o2 = ac.createOscillator();
  o2.type = "triangle";
  o2.frequency.value = f * 2;
  const g2 = ac.createGain();
  g2.gain.value = 0.18;
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vel * 0.7, t + 0.01);
  g.gain.setTargetAtTime(0, t + Math.max(0.03, dur - 0.05), 0.04);
  o.connect(g);
  o2.connect(g2);
  g2.connect(g);
  g.connect(ch.bass);
  o.start(t);
  o2.start(t);
  end([o, o2], t + dur + 0.4);
};

/** Acid (303-ish): saw through a resonant low-pass with an envelope. `accent` opens it more. */
export const acid = (ch: MixChain, midi: number, t: number, dur: number, cutoff = 900, accent = false) => {
  const { ac } = ch;
  const o = ac.createOscillator();
  o.type = "sawtooth";
  o.frequency.value = mtof(midi);
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = accent ? 14 : 9;
  const peak = cutoff * (accent ? 4 : 2.4);
  lp.frequency.setValueAtTime(peak, t);
  lp.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff * 0.5), t + Math.min(0.25, dur));
  const sat = drive(ac, 1.6);
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(accent ? 0.34 : 0.24, t + 0.004);
  g.gain.setTargetAtTime(0, t + dur * 0.9, 0.02);
  o.connect(lp);
  lp.connect(sat);
  sat.connect(g);
  g.connect(ch.bass);
  o.start(t);
  end([o], t + dur + 0.2);
};

/** Reese (drum & bass): two detuned saws, low-passed, slow phasing. */
export const reese = (ch: MixChain, midi: number, t: number, dur: number, vel = 0.8) => {
  const { ac } = ch;
  const f = mtof(midi);
  const a = ac.createOscillator();
  const b = ac.createOscillator();
  a.type = b.type = "sawtooth";
  a.frequency.value = f;
  b.frequency.value = f;
  a.detune.value = -14;
  b.detune.value = 14;
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 2;
  lp.frequency.setValueAtTime(380, t);
  lp.frequency.linearRampToValueAtTime(900, t + dur * 0.5);
  lp.frequency.linearRampToValueAtTime(420, t + dur);
  const sub = ac.createOscillator();
  sub.type = "sine";
  sub.frequency.value = f;
  const sg = ac.createGain();
  sg.gain.value = 0.6;
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vel * 0.32, t + 0.02);
  g.gain.setTargetAtTime(0, t + Math.max(0.05, dur - 0.06), 0.04);
  a.connect(lp);
  b.connect(lp);
  lp.connect(g);
  sub.connect(sg);
  sg.connect(g);
  g.connect(ch.bass);
  for (const o of [a, b, sub]) o.start(t);
  end([a, b, sub], t + dur + 0.3);
};

/* ---------------- chords and leads ---------------- */

/** Distorted power chord (root, fifth, octave). `mute` = short palm-muted chug. */
export const powerChord = (ch: MixChain, root: number, t: number, dur: number, mute = false, vel = 0.8) => {
  const { ac } = ch;
  const pre = ac.createGain();
  pre.gain.value = 0.5;
  const sources: Node[] = [];
  for (const [interval, detune] of [
    [0, -6],
    [0, 7],
    [7, -4],
    [12, 5],
  ]) {
    const o = ac.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = mtof(root + interval);
    o.detune.value = detune;
    o.connect(pre);
    sources.push(o);
  }
  const dist = drive(ac, 6);
  // Cabinet: cut fizz, bump the body.
  const cab = ac.createBiquadFilter();
  cab.type = "lowpass";
  cab.frequency.value = mute ? 1700 : 3200;
  cab.Q.value = 0.8;
  const body = ac.createBiquadFilter();
  body.type = "peaking";
  body.frequency.value = 220;
  body.gain.value = 5;
  const hp = ac.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 90;
  const g = ac.createGain();
  const level = vel * (mute ? 0.13 : 0.12);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + 0.004);
  if (mute) g.gain.setTargetAtTime(0, t + 0.02, 0.05);
  else g.gain.setTargetAtTime(0, t + Math.max(0.05, dur - 0.04), 0.05);
  pre.connect(dist);
  dist.connect(hp);
  hp.connect(cab);
  cab.connect(body);
  body.connect(g);
  g.connect(ch.bus);
  for (const s of sources) s.start(t);
  end(sources, t + (mute ? 0.35 : dur + 0.3));
};

/** Supersaw stab/lead: five detuned saws with a filter envelope. */
export const supersaw = (ch: MixChain, notes: number[], t: number, dur: number, vel = 0.6, bright = 1) => {
  const { ac } = ch;
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 1.2;
  lp.frequency.setValueAtTime(5200 * bright, t);
  lp.frequency.exponentialRampToValueAtTime(Math.max(600, 1400 * bright), t + Math.min(0.4, dur));
  const g = ac.createGain();
  const level = (vel * 0.14) / Math.sqrt(notes.length);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + 0.008);
  g.gain.setTargetAtTime(0, t + Math.max(0.04, dur - 0.05), 0.06);
  lp.connect(g);
  g.connect(ch.bus);
  const sources: Node[] = [];
  for (const midi of notes) {
    for (const d of [-18, -8, 0, 9, 17]) {
      const o = ac.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = mtof(midi);
      o.detune.value = d;
      o.connect(lp);
      o.start(t);
      sources.push(o);
    }
  }
  end(sources, t + dur + 0.4);
};

/** Synthwave pluck/arp: square-ish with quick filter decay. */
export const pluck = (ch: MixChain, midi: number, t: number, dur: number, vel = 0.6) => {
  const { ac } = ch;
  const o = ac.createOscillator();
  o.type = "square";
  o.frequency.value = mtof(midi);
  const o2 = ac.createOscillator();
  o2.type = "sawtooth";
  o2.frequency.value = mtof(midi);
  o2.detune.value = 9;
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 4;
  lp.frequency.setValueAtTime(3800, t);
  lp.frequency.exponentialRampToValueAtTime(500, t + 0.22);
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vel * 0.1, t + 0.003);
  g.gain.setTargetAtTime(0, t + 0.02, Math.min(0.3, dur));
  o.connect(lp);
  o2.connect(lp);
  lp.connect(g);
  g.connect(ch.bus);
  o.start(t);
  o2.start(t);
  end([o, o2], t + dur + 0.6);
};

/** FM bell (trap, dark ambient). */
export const bell = (ch: MixChain, midi: number, t: number, dur: number, vel = 0.6) => {
  const { ac } = ch;
  const f = mtof(midi);
  const c = ac.createOscillator();
  c.frequency.value = f;
  const m = ac.createOscillator();
  m.frequency.value = f * 3.5;
  const mg = ac.createGain();
  mg.gain.setValueAtTime(f * 2.2, t);
  mg.gain.exponentialRampToValueAtTime(f * 0.1, t + 1.2);
  m.connect(mg);
  mg.connect(c.frequency);
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vel * 0.16, t + 0.004);
  g.gain.setTargetAtTime(0, t + 0.01, Math.max(0.4, dur * 0.6));
  c.connect(g);
  g.connect(ch.bus);
  c.start(t);
  m.start(t);
  end([c, m], t + dur + 2.5);
};

/** Dark drone: detuned saws, very low filter that slowly breathes. */
export const drone = (ch: MixChain, notes: number[], t: number, dur: number, vel = 0.6, open = 0.5) => {
  const { ac } = ch;
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 3;
  lp.frequency.setValueAtTime(180, t);
  lp.frequency.linearRampToValueAtTime(260 + open * 1400, t + dur * 0.6);
  lp.frequency.linearRampToValueAtTime(220, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vel * 0.05, t + Math.min(2.5, dur * 0.4));
  g.gain.setTargetAtTime(0, t + Math.max(0.2, dur - 0.4), 0.5);
  lp.connect(g);
  g.connect(ch.bus);
  const sources: Node[] = [];
  for (const midi of notes) {
    for (const d of [-12, 0, 11]) {
      const o = ac.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = mtof(midi);
      o.detune.value = d;
      o.connect(lp);
      o.start(t);
      sources.push(o);
    }
  }
  end(sources, t + dur + 2);
};

/* ---------------- drums ---------------- */

export type KitHit =
  | "kick"
  | "kick808"
  | "kickRock"
  | "snare"
  | "snareRock"
  | "clap"
  | "rim"
  | "hat"
  | "openHat"
  | "ride"
  | "crash"
  | "tomHi"
  | "tomLo"
  | "boom";

export const hit = (ch: MixChain, type: KitHit, t: number, vel = 0.9) => {
  const { ac } = ch;
  const out = ch.drums;
  const env = (peak: number, decay: number, startAt = t) => {
    const g = ac.createGain();
    g.gain.setValueAtTime(peak, startAt);
    g.gain.exponentialRampToValueAtTime(0.0008, startAt + decay);
    return g;
  };
  const tone = (from: number, to: number, drop: number, peak: number, decay: number, type: OscillatorType = "sine") => {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + drop);
    const g = env(peak, decay);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + decay + 0.05);
  };
  const filtered = (typeF: BiquadFilterType, freq: number, q: number, peak: number, decay: number) => {
    const n = noise(ch, t, decay + 0.05);
    const f = ac.createBiquadFilter();
    f.type = typeF;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = env(peak, decay);
    n.connect(f);
    f.connect(g);
    g.connect(out);
  };
  switch (type) {
    case "kick":
      tone(160, 45, 0.12, vel * 1.0, 0.42);
      filtered("highpass", 3000, 0.7, vel * 0.08, 0.015);
      break;
    case "kickRock":
      tone(130, 52, 0.08, vel * 1.0, 0.3);
      filtered("bandpass", 2500, 1, vel * 0.18, 0.02);
      break;
    case "kick808":
      tone(110, 42, 0.18, vel * 1.0, 0.9);
      break;
    case "boom":
      tone(70, 28, 0.6, vel * 1.0, 2.4);
      filtered("lowpass", 300, 0.7, vel * 0.25, 1.2);
      break;
    case "snare":
      filtered("highpass", 1400, 0.7, vel * 0.42, 0.2);
      tone(210, 160, 0.08, vel * 0.32, 0.12, "triangle");
      break;
    case "snareRock":
      filtered("bandpass", 2400, 0.6, vel * 0.7, 0.28);
      filtered("highpass", 5000, 0.7, vel * 0.25, 0.18);
      tone(240, 180, 0.05, vel * 0.42, 0.14, "triangle");
      break;
    case "clap": {
      const n = noise(ch, t, 0.35);
      const bp = ac.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1500;
      bp.Q.value = 0.9;
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t);
      for (const k of [0, 0.011, 0.023]) {
        g.gain.setValueAtTime(vel * 0.55, t + k);
        g.gain.exponentialRampToValueAtTime(vel * 0.1, t + k + 0.01);
      }
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.3);
      n.connect(bp);
      bp.connect(g);
      g.connect(out);
      break;
    }
    case "rim":
      tone(1700, 1200, 0.01, vel * 0.25, 0.05, "square");
      filtered("bandpass", 3000, 3, vel * 0.2, 0.03);
      break;
    case "hat":
      filtered("highpass", 7800, 0.8, vel * 0.2, 0.045);
      break;
    case "openHat":
      filtered("highpass", 7000, 0.8, vel * 0.18, 0.32);
      break;
    case "ride":
      filtered("bandpass", 6500, 1.6, vel * 0.13, 0.5);
      tone(5200, 5000, 0.4, vel * 0.02, 0.4, "square");
      break;
    case "crash":
      filtered("highpass", 4800, 0.6, vel * 0.22, 1.8);
      break;
    case "tomHi":
      tone(240, 150, 0.2, vel * 0.7, 0.35);
      break;
    case "tomLo":
      tone(140, 85, 0.25, vel * 0.8, 0.45);
      break;
  }
};

/** Duck the instrument and bass buses on a kick (house/electro pumping). */
export const pumpAt = (ch: MixChain, t: number, beat: number, depth = 0.7) => {
  const g = ch.pump.gain;
  g.setValueAtTime(1 - depth, t);
  g.linearRampToValueAtTime(1, t + beat * 0.7);
};

/** Upward noise sweep for builds into a new section. */
export const riser = (ch: MixChain, t: number, dur: number, vel = 0.5) => {
  const { ac } = ch;
  const n = noise(ch, t, dur + 0.05);
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 3;
  bp.frequency.setValueAtTime(300, t);
  bp.frequency.exponentialRampToValueAtTime(7000, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vel * 0.2, t + dur);
  g.gain.linearRampToValueAtTime(0, t + dur + 0.04);
  n.connect(bp);
  bp.connect(g);
  g.connect(ch.bus);
};
