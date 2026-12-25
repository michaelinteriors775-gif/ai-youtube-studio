"use client";

/**
 * Browser-side audio work for narration: decoding takes, waveform peaks, and
 * joining takes into one WAV file. Nothing is uploaded.
 */

export const OUTPUT_RATE = 44_100;

/** Decodes to mono-capable PCM at OUTPUT_RATE (an OfflineAudioContext resamples for us). */
export async function decodeAudio(blob: Blob): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, 1, OUTPUT_RATE);
  try {
    return await ctx.decodeAudioData(await blob.arrayBuffer());
  } catch {
    throw new Error("This browser could not decode the audio.");
  }
}

function mono(buffer: AudioBuffer): Float32Array {
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0);
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) out[i] += data[i] / buffer.numberOfChannels;
  }
  return out;
}

export function peaks(buffer: AudioBuffer, buckets = 64): number[] {
  const data = mono(buffer);
  const size = Math.max(1, Math.floor(data.length / buckets));
  const out: number[] = [];
  let max = 0;
  for (let b = 0; b < buckets; b++) {
    let peak = 0;
    const end = Math.min(data.length, (b + 1) * size);
    for (let i = b * size; i < end; i++) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
    }
    out.push(peak);
    if (peak > max) max = peak;
  }
  return max > 0 ? out.map((p) => Math.round((p / max) * 1000) / 1000) : out;
}

/** 16-bit PCM mono WAV. */
export function encodeWav(samples: Float32Array, rate = OUTPUT_RATE): Blob {
  const bytes = samples.length * 2;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const ascii = (o: number, s: string) => [...s].forEach((ch, i) => view.setUint8(o + i, ch.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + bytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, bytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}

export interface JoinPart {
  blob: Blob;
  /** Seconds of silence after this part. */
  pauseAfter: number;
}

/**
 * Joins takes in order with silences between them. A short fade at each edge
 * avoids clicks where clips meet. Reports progress as parts are decoded.
 */
export async function joinTakes(parts: JoinPart[], onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<{ wav: Blob; duration: number; peaks: number[] }> {
  const chunks: Float32Array[] = [];
  let length = 0;
  for (let i = 0; i < parts.length; i++) {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    const data = mono(await decodeAudio(parts[i].blob)).slice();
    const fade = Math.min(Math.floor(OUTPUT_RATE * 0.006), Math.floor(data.length / 4));
    for (let f = 0; f < fade; f++) {
      const g = f / fade;
      data[f] *= g;
      data[data.length - 1 - f] *= g;
    }
    const gap = new Float32Array(Math.round(Math.max(0, i === parts.length - 1 ? 0 : parts[i].pauseAfter) * OUTPUT_RATE));
    chunks.push(data, gap);
    length += data.length + gap.length;
    onProgress?.(i + 1, parts.length);
  }
  const out = new Float32Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  const wav = encodeWav(out);
  const buckets = 400;
  const size = Math.max(1, Math.floor(out.length / buckets));
  const p: number[] = [];
  for (let b = 0; b < buckets; b++) {
    let peak = 0;
    for (let i = b * size; i < Math.min(out.length, (b + 1) * size); i++) peak = Math.max(peak, Math.abs(out[i]));
    p.push(peak);
  }
  const max = Math.max(...p, 0);
  return { wav, duration: out.length / OUTPUT_RATE, peaks: max ? p.map((v) => Math.round((v / max) * 1000) / 1000) : p };
}
