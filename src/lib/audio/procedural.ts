/**
 * Free, on-device sound: sound effects and music beds synthesised with the
 * Web Audio API (OfflineAudioContext) and saved as WAV. Nothing is sampled or
 * downloaded, so the result is the creator's own audio.
 *
 * Every render is deterministic for a given set of options and seed.
 */

export const SFX_RATE = 44_100;

/* ---------------------------------- Helpers --------------------------------- */

/** Small seeded PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randomSeed = () => Math.floor(Math.random() * 1_000_000);

function noiseBuffer(ctx: BaseAudioContext, seconds: number, rand: () => number, colour: "white" | "pink" = "white"): AudioBuffer {
  const len = Math.max(1, Math.ceil(seconds * ctx.sampleRate));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    // Paul Kellet's economy pink-noise filter.
    let b0 = 0,
      b1 = 0,
      b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = rand() * 2 - 1;
      if (colour === "white") d[i] = w;
      else {
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.25;
      }
    }
  }
  return buf;
}

function noiseSource(ctx: BaseAudioContext, buf: AudioBuffer, at = 0, loop = false): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.loop = loop;
  s.start(at);
  return s;
}

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** Interleaved 16-bit PCM WAV for any channel count. */
export function encodeWavBuffer(buffer: AudioBuffer): Blob {
  const ch = buffer.numberOfChannels;
  const frames = buffer.length;
  const bytes = frames * ch * 2;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const ascii = (o: number, s: string) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + bytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, ch, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * ch * 2, true);
  view.setUint16(32, ch * 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, bytes, true);
  const data = Array.from({ length: ch }, (_, c) => buffer.getChannelData(c));
  let o = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, data[c][i]));
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}

/** Scales the buffer so its loudest sample sits at `peak`. */
function normalize(buffer: AudioBuffer, peak = 0.89): AudioBuffer {
  let max = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) max = Math.max(max, Math.abs(d[i]));
  }
  if (max > 0.0001) {
    const k = peak / max;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] *= k;
    }
  }
  return buffer;
}

/** Bucketed peak levels for a waveform picture. */
export function bufferPeaks(buffer: AudioBuffer, buckets = 64): number[] {
  const d = buffer.getChannelData(0);
  const size = Math.max(1, Math.floor(d.length / buckets));
  const out: number[] = [];
  for (let b = 0; b < buckets; b++) {
    let m = 0;
    for (let i = b * size; i < Math.min(d.length, (b + 1) * size); i++) m = Math.max(m, Math.abs(d[i]));
    out.push(Math.round(m * 1000) / 1000);
  }
  return out;
}

export interface Rendered {
  buffer: AudioBuffer;
  wav: Blob;
  duration: number;
  peaks: number[];
}

function finish(buffer: AudioBuffer): Rendered {
  normalize(buffer);
  return { buffer, wav: encodeWavBuffer(buffer), duration: buffer.duration, peaks: bufferPeaks(buffer) };
}

/* ------------------------------- Sound effects ------------------------------ */

export const SFX_PRESETS = [
  { id: "whoosh", label: "Whoosh", description: "Air sweeping past, for cuts and fast movement.", min: 0.4, max: 3, default: 1.2 },
  { id: "riser", label: "Riser", description: "Rising tension that leads into a reveal.", min: 1, max: 10, default: 4 },
  { id: "impact", label: "Impact / boom", description: "Deep hit for title cards and big moments.", min: 0.8, max: 6, default: 2.5 },
  { id: "pop", label: "Pop / click", description: "Short UI pop for text and icons appearing.", min: 0.05, max: 0.6, default: 0.15 },
  { id: "ding", label: "Ding", description: "Bright bell for tips and highlights.", min: 0.5, max: 4, default: 1.6 },
  { id: "shimmer", label: "Shimmer", description: "Sparkling tones for magic or a clean reveal.", min: 1, max: 6, default: 2.5 },
  { id: "wind", label: "Wind ambience", description: "Gusting wind bed; loops under a scene.", min: 3, max: 60, default: 15 },
  { id: "room", label: "Room tone", description: "Quiet, even background air to fill silences.", min: 3, max: 60, default: 15 },
] as const;
export type SfxPreset = (typeof SFX_PRESETS)[number]["id"];

export interface SfxOptions {
  preset: SfxPreset;
  duration: number;
  /** 0–1: brighter, louder, more energy. */
  intensity: number;
  /** Pitch shift in semitones, −12 to 12. */
  pitch: number;
  seed: number;
}

export async function renderSfx(o: SfxOptions): Promise<Rendered> {
  const preset = SFX_PRESETS.find((p) => p.id === o.preset)!;
  const dur = Math.min(preset.max, Math.max(preset.min, o.duration));
  const tail = o.preset === "impact" || o.preset === "ding" || o.preset === "shimmer" ? 0 : 0.05;
  const ctx = new OfflineAudioContext(2, Math.ceil((dur + tail) * SFX_RATE), SFX_RATE);
  const rand = rng(o.seed);
  const k = Math.max(0, Math.min(1, o.intensity));
  const p = 2 ** (Math.max(-12, Math.min(12, o.pitch)) / 12);
  const out = ctx.createGain();
  out.connect(ctx.destination);

  switch (o.preset) {
    case "whoosh": {
      const n = noiseSource(ctx, noiseBuffer(ctx, dur, rand, "pink"));
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 1.2 + k * 2;
      const peakAt = dur * (0.45 + rand() * 0.15);
      bp.frequency.setValueAtTime(250 * p, 0);
      bp.frequency.exponentialRampToValueAtTime((1800 + 2500 * k) * p, peakAt);
      bp.frequency.exponentialRampToValueAtTime(400 * p, dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, 0);
      g.gain.exponentialRampToValueAtTime(1, peakAt);
      g.gain.exponentialRampToValueAtTime(0.0001, dur);
      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(-0.8, 0);
      pan.pan.linearRampToValueAtTime(0.8, dur);
      n.connect(bp).connect(g).connect(pan).connect(out);
      break;
    }
    case "riser": {
      const n = noiseSource(ctx, noiseBuffer(ctx, dur, rand));
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(200 * p, 0);
      hp.frequency.exponentialRampToValueAtTime((3000 + 5000 * k) * p, dur);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, 0);
      ng.gain.exponentialRampToValueAtTime(0.6, dur * 0.98);
      ng.gain.linearRampToValueAtTime(0, dur);
      n.connect(hp).connect(ng).connect(out);
      for (const detune of [-8, 0, 8]) {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.detune.value = detune;
        osc.frequency.setValueAtTime(110 * p, 0);
        osc.frequency.exponentialRampToValueAtTime(110 * p * (2 + 2 * k), dur);
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(400, 0);
        lp.frequency.exponentialRampToValueAtTime(4000 + 4000 * k, dur);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.0001, 0);
        og.gain.exponentialRampToValueAtTime(0.18, dur * 0.98);
        og.gain.linearRampToValueAtTime(0, dur);
        osc.connect(lp).connect(og).connect(out);
        osc.start(0);
        osc.stop(dur);
      }
      break;
    }
    case "impact": {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(140 * p, 0);
      osc.frequency.exponentialRampToValueAtTime(32 * p, Math.min(dur, 0.9));
      const og = ctx.createGain();
      og.gain.setValueAtTime(1, 0);
      og.gain.exponentialRampToValueAtTime(0.0001, dur);
      osc.connect(og).connect(out);
      osc.start(0);
      osc.stop(dur);
      const n = noiseSource(ctx, noiseBuffer(ctx, dur, rand, "pink"));
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(1500 + 4000 * k, 0);
      lp.frequency.exponentialRampToValueAtTime(120, dur);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.5 + 0.6 * k, 0);
      ng.gain.exponentialRampToValueAtTime(0.0001, Math.min(dur, 0.25 + dur * 0.5));
      n.connect(lp).connect(ng).connect(out);
      // Gentle saturation for weight.
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) {
        const x = (i / 1023) * 2 - 1;
        curve[i] = Math.tanh(x * (1.5 + 2 * k));
      }
      shaper.curve = curve;
      out.disconnect();
      out.connect(shaper).connect(ctx.destination);
      break;
    }
    case "pop": {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime((700 + 500 * k) * p, 0);
      osc.frequency.exponentialRampToValueAtTime(300 * p, dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, 0);
      g.gain.exponentialRampToValueAtTime(1, 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, dur);
      osc.connect(g).connect(out);
      osc.start(0);
      osc.stop(dur);
      break;
    }
    case "ding": {
      const base = (880 + 440 * k) * p;
      const partials = [
        [1, 1],
        [2.76, 0.4],
        [5.4, 0.2],
        [8.93, 0.08],
      ];
      for (const [ratio, level] of partials) {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = base * ratio;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, 0);
        g.gain.exponentialRampToValueAtTime(level, 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, dur / ratio ** 0.5);
        osc.connect(g).connect(out);
        osc.start(0);
        osc.stop(dur);
      }
      break;
    }
    case "shimmer": {
      const scale = [0, 2, 4, 7, 9];
      const count = 8 + Math.round(10 * k);
      for (let i = 0; i < count; i++) {
        const t = (i / count) * dur * 0.6 + rand() * 0.05;
        const note = 84 + scale[Math.floor(rand() * scale.length)] + 12 * Math.floor(rand() * 2);
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = midiHz(note) * p;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, Math.min(dur, t + 0.4 + rand() * dur * 0.5));
        const pan = ctx.createStereoPanner();
        pan.pan.value = rand() * 1.6 - 0.8;
        osc.connect(g).connect(pan).connect(out);
        osc.start(t);
        osc.stop(dur);
      }
      break;
    }
    case "wind": {
      const n = noiseSource(ctx, noiseBuffer(ctx, dur, rand, "pink"));
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 0.8;
      // Gusts: a slow random walk on the filter frequency and level.
      const g = ctx.createGain();
      let t = 0;
      bp.frequency.setValueAtTime(400 * p, 0);
      g.gain.setValueAtTime(0.3, 0);
      while (t < dur) {
        t += 0.6 + rand() * 1.4;
        const gust = rand();
        bp.frequency.linearRampToValueAtTime((250 + gust * (600 + 900 * k)) * p, Math.min(t, dur));
        g.gain.linearRampToValueAtTime(0.25 + gust * 0.75, Math.min(t, dur));
      }
      const fade = ctx.createGain();
      fade.gain.setValueAtTime(0, 0);
      fade.gain.linearRampToValueAtTime(1, Math.min(1, dur / 4));
      fade.gain.setValueAtTime(1, Math.max(0, dur - Math.min(1, dur / 4)));
      fade.gain.linearRampToValueAtTime(0, dur);
      n.connect(bp).connect(g).connect(fade).connect(out);
      break;
    }
    case "room": {
      const n = noiseSource(ctx, noiseBuffer(ctx, dur, rand, "pink"));
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = (500 + 1500 * k) * p;
      const hum = ctx.createOscillator();
      hum.frequency.value = 50;
      const hg = ctx.createGain();
      hg.gain.value = 0.02 * k;
      hum.connect(hg).connect(out);
      hum.start(0);
      hum.stop(dur);
      const fade = ctx.createGain();
      fade.gain.setValueAtTime(0, 0);
      fade.gain.linearRampToValueAtTime(1, 0.5);
      fade.gain.setValueAtTime(1, Math.max(0.5, dur - 0.5));
      fade.gain.linearRampToValueAtTime(0, dur);
      n.connect(lp).connect(fade).connect(out);
      break;
    }
  }
  const buffer = finish(await ctx.startRendering());
  // Ambience beds sit quietly; normalize them lower so they don't shout when previewed.
  if (o.preset === "room" || o.preset === "wind") {
    const gain = o.preset === "room" ? 0.25 : 0.6;
    for (let c = 0; c < buffer.buffer.numberOfChannels; c++) buffer.buffer.getChannelData(c).forEach((v, i, a) => (a[i] = v * gain));
    return { ...buffer, wav: encodeWavBuffer(buffer.buffer), peaks: bufferPeaks(buffer.buffer) };
  }
  return buffer;
}

/* -------------------------------- Music beds -------------------------------- */

type Layer = "pad" | "bass" | "arp" | "drums";

export const MOODS = [
  { id: "calm", label: "Calm", description: "Soft major chords, slow and warm.", key: 60, minor: false, bpm: 72, prog: [0, 7, 9, 5], layers: ["pad", "arp"] as Layer[], arp: "quarter", drums: "none" },
  { id: "uplifting", label: "Uplifting", description: "Bright, hopeful, steady beat.", key: 55, minor: false, bpm: 108, prog: [0, 7, 9, 5], layers: ["pad", "bass", "arp", "drums"] as Layer[], arp: "eighth", drums: "pop" },
  { id: "reflective", label: "Reflective", description: "Gentle and a little bittersweet.", key: 65, minor: false, bpm: 66, prog: [9, 5, 0, 7], layers: ["pad", "arp"] as Layer[], arp: "quarter", drums: "none" },
  { id: "mysterious", label: "Mysterious", description: "Dark minor colours with sparse bells.", key: 57, minor: true, bpm: 70, prog: [0, 5, 8, 7], layers: ["pad", "bass", "arp"] as Layer[], arp: "sparse", drums: "none" },
  { id: "tense", label: "Tense", description: "Pulsing low notes that build suspense.", key: 50, minor: true, bpm: 92, prog: [0, 0, 8, 7], layers: ["pad", "bass", "drums"] as Layer[], arp: "eighth", drums: "half" },
  { id: "energetic", label: "Energetic", description: "Driving four-on-the-floor beat.", key: 52, minor: true, bpm: 124, prog: [0, 8, 3, 10], layers: ["pad", "bass", "arp", "drums"] as Layer[], arp: "sixteenth", drums: "four" },
] as const;
export type MoodId = (typeof MOODS)[number]["id"];
export const BED_LAYERS: { id: Layer; label: string }[] = [
  { id: "pad", label: "Pad chords" },
  { id: "bass", label: "Bass" },
  { id: "arp", label: "Melody notes" },
  { id: "drums", label: "Drums" },
];

export const BED_MIN = 10;
export const BED_MAX = 180;

export interface BedOptions {
  mood: MoodId;
  duration: number;
  /** Tempo change, −20 to +20 BPM. */
  tempoShift: number;
  /** Transpose, −6 to +6 semitones. */
  transpose: number;
  layers: Layer[];
  seed: number;
}

export const defaultBed = (mood: MoodId): BedOptions => ({ mood, duration: 60, tempoShift: 0, transpose: 0, layers: [...MOODS.find((m) => m.id === mood)!.layers], seed: randomSeed() });

/** Chord (semitones above the key) built on a scale degree given as an offset. */
function chordAt(root: number, minorKey: boolean): number[] {
  // Diatonic quality from the degree, in major or natural minor.
  const majorQ: Record<number, "M" | "m" | "d"> = { 0: "M", 2: "m", 4: "m", 5: "M", 7: "M", 9: "m", 11: "d" };
  const minorQ: Record<number, "M" | "m" | "d"> = { 0: "m", 2: "d", 3: "M", 5: "m", 7: "m", 8: "M", 10: "M" };
  let q = (minorKey ? minorQ : majorQ)[root] ?? "M";
  // Harmonic-minor V for a stronger pull home.
  if (minorKey && root === 7) q = "M";
  const third = q === "M" ? 4 : 3;
  const fifth = q === "d" ? 6 : 7;
  const seventh = q === "M" ? (minorKey && root === 7 ? 10 : 11) : 10;
  return [root, root + third, root + fifth, root + seventh];
}

export async function renderBed(o: BedOptions, onProgress?: (fraction: number) => void): Promise<Rendered> {
  const mood = MOODS.find((m) => m.id === o.mood)!;
  const dur = Math.min(BED_MAX, Math.max(BED_MIN, o.duration));
  const bpm = Math.max(50, Math.min(150, mood.bpm + o.tempoShift));
  const beat = 60 / bpm;
  const bar = beat * 4;
  const key = mood.key + Math.max(-6, Math.min(6, Math.round(o.transpose)));
  const ringOut = 2.5;
  const ctx = new OfflineAudioContext(2, Math.ceil(dur * SFX_RATE), SFX_RATE);
  const rand = rng(o.seed);
  const layers = new Set(o.layers);

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 3;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0, 0);
  master.gain.linearRampToValueAtTime(1, Math.min(2, dur / 6));
  master.gain.setValueAtTime(1, Math.max(0, dur - ringOut));
  master.gain.linearRampToValueAtTime(0, dur);
  comp.connect(master).connect(ctx.destination);

  // A short stereo "room" made from two delays.
  const verbIn = ctx.createGain();
  verbIn.gain.value = 0.25;
  for (const [t, pan] of [
    [0.13, -0.6],
    [0.21, 0.6],
  ] as const) {
    const d = ctx.createDelay(1);
    d.delayTime.value = t;
    const fb = ctx.createGain();
    fb.gain.value = 0.35;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 2500;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    verbIn.connect(d);
    d.connect(lp).connect(fb).connect(d);
    lp.connect(p).connect(comp);
  }
  const bus = ctx.createGain();
  bus.connect(comp);
  bus.connect(verbIn);

  // The last chord starts early enough to ring out inside the chosen length.
  const lastStart = dur - ringOut;
  const bars = Math.ceil(lastStart / bar);
  const noise = noiseBuffer(ctx, 0.3, rand);

  for (let b = 0; b < bars; b++) {
    const t0 = b * bar;
    if (t0 >= lastStart) break;
    const degree = mood.prog[b % mood.prog.length];
    const chord = chordAt(degree, mood.minor).map((n) => n + key);
    const final = t0 + bar >= lastStart;
    const len = final ? dur - t0 - 0.1 : bar;

    if (layers.has("pad")) {
      for (const [i, n] of chord.entries()) {
        for (const det of [-6, 6]) {
          const osc = ctx.createOscillator();
          osc.type = i === 0 ? "triangle" : "sawtooth";
          osc.frequency.value = midiHz(n);
          osc.detune.value = det + (rand() - 0.5) * 4;
          const lp = ctx.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.value = mood.minor ? 900 : 1300;
          const g = ctx.createGain();
          const level = i === 0 ? 0.05 : 0.035;
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.linearRampToValueAtTime(level, t0 + Math.min(0.8, bar * 0.3));
          g.gain.setValueAtTime(level, t0 + len - 0.25);
          g.gain.linearRampToValueAtTime(0.0001, t0 + len + 0.05);
          const pan = ctx.createStereoPanner();
          pan.pan.value = det < 0 ? -0.35 : 0.35;
          osc.connect(lp).connect(g).connect(pan).connect(bus);
          osc.start(t0);
          osc.stop(t0 + len + 0.1);
        }
      }
    }

    if (layers.has("bass")) {
      const root = midiHz(chord[0] - (degree > 6 ? 24 : 12));
      const steps = mood.id === "tense" ? 8 : mood.id === "energetic" ? 8 : 4;
      const step = bar / steps;
      for (let s = 0; s < steps; s++) {
        const t = t0 + s * step;
        if (t >= lastStart) break;
        if (steps === 4 && s % 2 === 1 && mood.id !== "uplifting") continue;
        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.value = root;
        const g = ctx.createGain();
        const l = final && s === steps - 1 ? step + ringOut * 0.5 : step * 0.9;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.22, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + l);
        osc.connect(g).connect(comp);
        osc.start(t);
        osc.stop(t + l + 0.05);
      }
    }

    if (layers.has("arp")) {
      const per = mood.arp === "sixteenth" ? 16 : mood.arp === "eighth" ? 8 : 4;
      const step = bar / per;
      const notes = [...chord, chord[1] + 12, chord[2] + 12].map((n) => n + 12);
      for (let s = 0; s < per; s++) {
        const t = t0 + s * step;
        if (t >= lastStart) break;
        if (mood.arp === "sparse" && rand() < 0.55) continue;
        const pick = mood.arp === "sparse" ? notes[Math.floor(rand() * notes.length)] + 12 : notes[(s + (b % 2) * 2) % notes.length];
        const osc = ctx.createOscillator();
        osc.type = mood.arp === "sparse" ? "sine" : "triangle";
        osc.frequency.value = midiHz(pick);
        const g = ctx.createGain();
        const l = mood.arp === "sparse" ? 1.6 : Math.min(0.9, step * 1.8);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(mood.arp === "sixteenth" ? 0.05 : 0.08, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + l);
        const pan = ctx.createStereoPanner();
        pan.pan.value = Math.sin(s * 1.3) * 0.5;
        osc.connect(g).connect(pan).connect(bus);
        osc.start(t);
        osc.stop(t + l + 0.05);
      }
    }

    if (layers.has("drums") && mood.drums !== "none") {
      for (let s = 0; s < 8; s++) {
        const t = t0 + s * (beat / 2);
        if (t >= lastStart) break;
        const onBeat = s % 2 === 0;
        const kick = mood.drums === "four" ? onBeat : mood.drums === "half" ? s === 0 || s === 4 : s === 0 || s === 5;
        const snare = mood.drums === "pop" || mood.drums === "four" ? s === 2 || s === 6 : false;
        const hat = mood.drums !== "half" && !onBeat;
        if (kick) {
          const osc = ctx.createOscillator();
          osc.frequency.setValueAtTime(150, t);
          osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.7, t);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
          osc.connect(g).connect(comp);
          osc.start(t);
          osc.stop(t + 0.4);
        }
        if (snare || hat) {
          const n = ctx.createBufferSource();
          n.buffer = noise;
          const f = ctx.createBiquadFilter();
          f.type = snare ? "bandpass" : "highpass";
          f.frequency.value = snare ? 1800 : 7000;
          const g = ctx.createGain();
          const l = snare ? 0.18 : 0.05;
          g.gain.setValueAtTime(snare ? 0.35 : 0.09, t);
          g.gain.exponentialRampToValueAtTime(0.0001, t + l);
          n.connect(f).connect(g).connect(snare ? bus : comp);
          n.start(t);
          n.stop(t + l + 0.02);
        }
      }
    }
    onProgress?.((b + 1) / bars / 2);
  }
  const rendered = await ctx.startRendering();
  onProgress?.(1);
  return finish(rendered);
}

/* --------------------------- Storyboard suggestions -------------------------- */

const MOOD_WORDS: [MoodId, RegExp][] = [
  ["tense", /\b(tense|tension|suspense|danger|threat|dark|ominous|thriller|horror|urgent|dramatic)\b/i],
  ["mysterious", /\b(myster\w*|eerie|curious|secret|unknown|ancient|ambient|atmospher\w*|haunting)\b/i],
  ["energetic", /\b(energetic|energy|fast|action|hype|intense|driving|exciting|epic|electronic)\b/i],
  ["uplifting", /\b(uplifting|upbeat|happy|hopeful|inspir\w*|positive|bright|cheerful|triumph\w*|optimistic)\b/i],
  ["reflective", /\b(reflective|sad|emotional|nostalgic|melanchol\w*|bittersweet|thoughtful|piano)\b/i],
  ["calm", /\b(calm|gentle|soft|relax\w*|peaceful|chill|lo-?fi|quiet|warm|light)\b/i],
];

/** Mood whose words appear in a scene's music note, if any. */
export function moodFromText(text: string): MoodId | null {
  for (const [id, re] of MOOD_WORDS) if (re.test(text)) return id;
  return null;
}

const SFX_WORDS: [SfxPreset, RegExp][] = [
  ["whoosh", /\b(whoosh|swoosh|swish|transition|swipe|fly|flying)\b/i],
  ["riser", /\b(riser|rise|rising|build|build-?up|swell)\b/i],
  ["impact", /\b(impact|boom|hit|slam|thud|explosion|bang|crash|drum hit)\b/i],
  ["pop", /\b(pop|click|tap|blip|ui)\b/i],
  ["ding", /\b(ding|bell|chime|notification|ping)\b/i],
  ["shimmer", /\b(shimmer|sparkle|magic|twinkle|glitter)\b/i],
  ["wind", /\b(wind|breeze|storm|gust)\b/i],
  ["room", /\b(room tone|ambience|ambient|background noise|hum)\b/i],
];

/** Effect presets whose words appear in a scene's sound note. */
export function sfxFromText(text: string): SfxPreset[] {
  return SFX_WORDS.filter(([, re]) => re.test(text)).map(([id]) => id);
}
