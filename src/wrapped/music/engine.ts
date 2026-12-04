// Web Audio synth for the wrapped soundtrack: a mix chain (compressor, soft
// clipper, reverb), a few synthesized instruments and drums. Ported from the
// music lab (music-journey/music-lab.html); everything is generated, no samples.

export type Instrument = "piano" | "epiano" | "kalimba" | "pad" | "flute" | "guitar";
export type DrumId = "kick" | "snare" | "hat" | "clap" | "crash";

export interface MixChain {
  ac: BaseAudioContext;
  master: GainNode;
  /** Instruments (dry + reverb send). */
  bus: GainNode;
  drums: GainNode;
}

export const mtof = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const noiseBuffer = (ac: BaseAudioContext) => {
  let buffer = noiseCache.get(ac);
  if (buffer) return buffer;
  buffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  noiseCache.set(ac, buffer);
  return buffer;
};

const impulse = (ac: BaseAudioContext, seconds: number) => {
  const n = Math.floor(ac.sampleRate * seconds);
  const buffer = ac.createBuffer(2, n, ac.sampleRate);
  for (let c = 0; c < 2; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < n; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2;
  }
  return buffer;
};

export const makeChain = (ac: BaseAudioContext, reverb = 0.32): MixChain => {
  const master = ac.createGain();
  master.gain.value = 0;
  const compressor = ac.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.knee.value = 12;
  compressor.ratio.value = 6;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;
  // Soft clipper so dense chords never crack.
  const clip = ac.createWaveShaper();
  const curve = new Float32Array(2048);
  for (let i = 0; i < curve.length; i += 1) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = (0.94 * Math.tanh(1.4 * x)) / Math.tanh(1.4);
  }
  clip.curve = curve;
  clip.oversample = "2x";
  master.connect(compressor);
  compressor.connect(clip);
  clip.connect(ac.destination);

  const rev = ac.createConvolver();
  rev.buffer = impulse(ac, 2.8);
  const wet = ac.createGain();
  wet.gain.value = reverb * 0.9;
  rev.connect(wet);
  wet.connect(master);
  const bus = ac.createGain();
  bus.gain.value = 0.6;
  bus.connect(master);
  bus.connect(rev);
  const drums = ac.createGain();
  drums.gain.value = 0.7;
  drums.connect(master);
  const drumSend = ac.createGain();
  drumSend.gain.value = 0.12;
  drums.connect(drumSend);
  drumSend.connect(rev);
  return { ac, master, bus, drums };
};

const SUSTAINED = new Set<Instrument>(["pad", "flute"]);
export const isSustained = (inst: Instrument) => SUSTAINED.has(inst);

/** One note. `dur` in seconds; the voice frees itself afterwards. */
export const voice = (ch: MixChain, inst: Instrument, midi: number, t: number, dur: number, vel = 0.8) => {
  const { ac } = ch;
  const f = mtof(midi);
  const env = ac.createGain();
  env.gain.value = 0;
  const rel = ac.createGain();
  env.connect(rel);
  rel.connect(ch.bus);
  const sources: AudioScheduledSourceNode[] = [];
  let release = 0.35;
  const osc = (type: OscillatorType, freq: number, detune = 0) => {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    if (detune) o.detune.value = detune;
    sources.push(o);
    return o;
  };

  if (inst === "kalimba") {
    for (const [h, a, tau] of [
      [1, 1, 0.6],
      [2, 0.07, 0.25],
      [5.95, 0.25, 0.06],
      [8.93, 0.07, 0.03],
    ]) {
      const o = osc("sine", f * h);
      const g = ac.createGain();
      g.gain.setValueAtTime(a, t);
      g.gain.setTargetAtTime(0, t + 0.003, tau);
      o.connect(g);
      g.connect(env);
    }
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel * 0.4, t + 0.002);
    release = 0.7;
  } else if (inst === "guitar") {
    // Filtered-saw pluck plus a short noise "pick".
    const low = midi < 52 ? 1.5 : 1;
    const o1 = osc("sawtooth", f);
    const o2 = osc("sawtooth", f, 6);
    const o3 = osc("triangle", f * 2, -3);
    const lp = ac.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 1.1;
    lp.frequency.setValueAtTime(Math.min(9000, f * 10), t);
    lp.frequency.setTargetAtTime(Math.max(200, f * 1.4), t + 0.004, 0.08 * low);
    const g3 = ac.createGain();
    g3.gain.value = 0.3;
    o1.connect(lp);
    o2.connect(lp);
    o3.connect(g3);
    g3.connect(lp);
    const body = ac.createBiquadFilter();
    body.type = "peaking";
    body.frequency.value = 210;
    body.gain.value = 4;
    lp.connect(body);
    body.connect(env);
    const n = ac.createBufferSource();
    n.buffer = noiseBuffer(ac);
    const nb = ac.createBiquadFilter();
    nb.type = "bandpass";
    nb.frequency.value = Math.min(6000, f * 5);
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.5, t);
    ng.gain.setTargetAtTime(0, t, 0.006);
    n.connect(nb);
    nb.connect(ng);
    ng.connect(env);
    n.start(t);
    n.stop(t + 0.06);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel * 0.2, t + 0.003);
    env.gain.setTargetAtTime(0, t + 0.01, 0.9 * low);
    release = 0.25;
  } else if (inst === "epiano") {
    // FM: sine carrier, 1:1 modulator with a decaying index, plus a bell tine.
    const c = osc("sine", f);
    const m = osc("sine", f);
    const tine = osc("sine", f * 4, 7);
    const mg = ac.createGain();
    const index = f * (f > 600 ? 0.5 : 1) * (0.4 + vel * 0.6);
    mg.gain.setValueAtTime(index, t);
    mg.gain.setTargetAtTime(index * 0.12, t + 0.004, 0.22);
    m.connect(mg);
    mg.connect(c.frequency);
    c.connect(env);
    const tg = ac.createGain();
    tg.gain.setValueAtTime(f > 900 ? 0.08 : 0.16, t);
    tg.gain.setTargetAtTime(0, t + 0.002, 0.1);
    tine.connect(tg);
    tg.connect(env);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel * 0.32, t + 0.003);
    env.gain.setTargetAtTime(0, t + 0.01, f > 700 ? 1.1 : 2);
    release = 0.35;
  } else if (inst === "pad") {
    const o1 = osc("sawtooth", f, -11);
    const o2 = osc("sawtooth", f, 11);
    const o3 = osc("triangle", f * 2, 4);
    const lfo = osc("sine", 0.23);
    const lp = ac.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 2;
    const cut = Math.min(2400, f * 3.5);
    lp.frequency.setValueAtTime(250, t);
    lp.frequency.linearRampToValueAtTime(cut, t + 1.6);
    const lg = ac.createGain();
    lg.gain.value = cut * 0.25;
    lfo.connect(lg);
    lg.connect(lp.frequency);
    const g3 = ac.createGain();
    g3.gain.value = 0.35;
    o1.connect(lp);
    o2.connect(lp);
    o3.connect(g3);
    g3.connect(lp);
    lp.connect(env);
    const attack = Math.min(0.9, Math.max(0.05, dur * 0.35));
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel * 0.12, t + attack);
    release = 1.4;
  } else if (inst === "flute") {
    const o1 = osc("sine", f);
    const o2 = osc("triangle", f * 2, 3);
    const lfo = osc("sine", 5);
    const g2 = ac.createGain();
    g2.gain.value = 0.12;
    o2.connect(g2);
    g2.connect(env);
    o1.connect(env);
    const lg = ac.createGain();
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(0, t + 0.25);
    lg.gain.linearRampToValueAtTime(14, t + 0.8);
    lfo.connect(lg);
    lg.connect(o1.detune);
    lg.connect(o2.detune);
    const n = ac.createBufferSource();
    n.buffer = noiseBuffer(ac);
    n.loop = true;
    sources.push(n);
    const bp = ac.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = Math.min(8000, f * 2);
    bp.Q.value = 1.5;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.35, t);
    ng.gain.setTargetAtTime(0.06, t + 0.03, 0.08);
    n.connect(bp);
    bp.connect(ng);
    ng.connect(env);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel * 0.26, t + 0.06);
    env.gain.linearRampToValueAtTime(vel * 0.22, t + 0.3);
    release = 0.25;
  } else {
    // Piano: decaying additive partials plus a short hammer.
    const bright = f > 700 ? 0.55 : 1;
    for (const [h, a, dt, tau] of [
      [1, 1, 0, 1.3],
      [2, 0.42, 1, 0.7],
      [3, 0.16, -2, 0.45],
      [4, 0.08, 3, 0.3],
    ]) {
      const o = osc("sine", f * h, dt);
      const g = ac.createGain();
      g.gain.setValueAtTime(a, t);
      g.gain.setTargetAtTime(0, t + 0.01, tau * bright);
      o.connect(g);
      g.connect(env);
    }
    const hammer = osc("triangle", f);
    const hg = ac.createGain();
    hg.gain.setValueAtTime(0.35, t);
    hg.gain.setTargetAtTime(0, t, 0.04);
    hammer.connect(hg);
    hg.connect(env);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel * 0.3, t + 0.004);
    env.gain.setTargetAtTime(0, t + 0.01, 2.2 * bright);
    release = 0.4;
  }

  for (const s of sources) s.start(t);
  const end = t + dur;
  rel.gain.setValueAtTime(1, end);
  rel.gain.setTargetAtTime(0, end, release / 4);
  for (const s of sources) {
    try {
      s.stop(end + release * 2 + 0.1);
    } catch {
      // Already stopped.
    }
  }
};

export const drum = (ch: MixChain, type: DrumId, t: number, vel: number) => {
  const { ac } = ch;
  const out = ch.drums;
  const noise = (seconds: number) => {
    const n = ac.createBufferSource();
    n.buffer = noiseBuffer(ac);
    n.start(t);
    n.stop(t + seconds);
    return n;
  };
  if (type === "kick") {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    g.gain.setValueAtTime(vel, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + 0.5);
  } else if (type === "snare") {
    const n = noise(0.22);
    const hp = ac.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1200;
    const g = ac.createGain();
    g.gain.setValueAtTime(vel * 0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    n.connect(hp);
    hp.connect(g);
    g.connect(out);
    const o = ac.createOscillator();
    const g2 = ac.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(200, t);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.1);
    g2.gain.setValueAtTime(vel * 0.4, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g2);
    g2.connect(out);
    o.start(t);
    o.stop(t + 0.15);
  } else if (type === "hat") {
    const n = noise(0.07);
    const hp = ac.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 7500;
    const g = ac.createGain();
    g.gain.setValueAtTime(vel * 0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
    n.connect(hp);
    hp.connect(g);
    g.connect(out);
  } else if (type === "crash") {
    const n = noise(1.6);
    const hp = ac.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 5200;
    const g = ac.createGain();
    g.gain.setValueAtTime(vel * 0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
    n.connect(hp);
    hp.connect(g);
    g.connect(out);
  } else {
    const n = noise(0.3);
    const bp = ac.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1500;
    bp.Q.value = 0.9;
    const g = ac.createGain();
    // Three quick slaps and a tail.
    g.gain.setValueAtTime(0, t);
    for (const k of [0, 0.012, 0.024]) {
      g.gain.setValueAtTime(vel * 0.45, t + k);
      g.gain.exponentialRampToValueAtTime(vel * 0.08, t + k + 0.01);
    }
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    n.connect(bp);
    bp.connect(g);
    g.connect(out);
  }
};

/** Airy sweep for a slide change: band-passed noise gliding down. */
export const whoosh = (ch: MixChain, t: number, dur = 0.7) => {
  const { ac } = ch;
  const n = ac.createBufferSource();
  n.buffer = noiseBuffer(ac);
  n.loop = true;
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 2.2;
  bp.frequency.setValueAtTime(5200, t);
  bp.frequency.exponentialRampToValueAtTime(420, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + dur * 0.25);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(bp);
  bp.connect(g);
  g.connect(ch.bus);
  n.start(t);
  n.stop(t + dur + 0.05);
};
