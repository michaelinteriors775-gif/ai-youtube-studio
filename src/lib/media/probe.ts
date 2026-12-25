"use client";

import type { AssetKind } from "@/lib/types";

/**
 * Browser-side media analysis: no uploads, no server.
 * - Reads duration / dimensions via native media elements.
 * - Captures a poster frame with Canvas.
 * - Builds an audio waveform with the Web Audio API.
 */

export const ACCEPTED_TYPES = "video/*,audio/*,image/*";

/** Above this size we skip waveform decoding (decodeAudioData loads the whole file into memory). */
const MAX_WAVEFORM_BYTES = 150 * 1024 * 1024;
const WAVEFORM_BUCKETS = 400;
const POSTER_MAX_EDGE = 480;

export interface ProbeResult {
  kind: AssetKind;
  duration?: number;
  width?: number;
  height?: number;
  poster?: Blob;
  waveform?: number[];
  /** Non-fatal issues, e.g. "waveform skipped". */
  warnings: string[];
}

export function kindFromFile(file: File): AssetKind | null {
  const t = file.type;
  if (t.startsWith("video/")) return "video";
  if (t.startsWith("audio/")) return "audio";
  if (t.startsWith("image/")) return "image";
  // Some OSes leave type empty; fall back to extension.
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (["mp4", "mov", "webm", "mkv", "m4v"].includes(ext)) return "video";
  if (["mp3", "wav", "ogg", "m4a", "aac", "flac", "opus"].includes(ext)) return "audio";
  if (["png", "jpg", "jpeg", "webp", "gif", "avif", "svg"].includes(ext)) return "image";
  return null;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | undefined> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? undefined), "image/webp", 0.82));
}

function scaledCanvas(srcW: number, srcH: number): HTMLCanvasElement {
  const scale = Math.min(1, POSTER_MAX_EDGE / Math.max(srcW, srcH));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(srcW * scale));
  c.height = Math.max(1, Math.round(srcH * scale));
  return c;
}

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(msg)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function probeImage(file: File): Promise<Partial<ProbeResult>> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await withTimeout(img.decode(), 15000, "Image took too long to decode");
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    let poster: Blob | undefined;
    if (width && height) {
      const c = scaledCanvas(width, height);
      c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
      poster = await canvasToBlob(c);
    }
    return { width, height, poster };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function probeVideo(file: File): Promise<Partial<ProbeResult>> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  try {
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("This browser cannot decode this video format."));
      }),
      20000,
      "Video metadata took too long to load",
    );
    const duration = Number.isFinite(video.duration) ? video.duration : undefined;
    const width = video.videoWidth || undefined;
    const height = video.videoHeight || undefined;

    let poster: Blob | undefined;
    if (width && height) {
      const target = duration ? Math.min(duration * 0.1, 3) : 0;
      await withTimeout(
        new Promise<void>((resolve) => {
          video.onseeked = () => resolve();
          video.currentTime = target;
        }),
        10000,
        "Seeking for poster frame timed out",
      ).catch(() => undefined);
      const c = scaledCanvas(width, height);
      c.getContext("2d")?.drawImage(video, 0, 0, c.width, c.height);
      poster = await canvasToBlob(c);
    }
    return { duration, width, height, poster };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function probeAudioDuration(file: File): Promise<number | undefined> {
  const url = URL.createObjectURL(file);
  const audio = document.createElement("audio");
  audio.preload = "metadata";
  audio.src = url;
  try {
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        audio.onloadedmetadata = () => resolve();
        audio.onerror = () => reject(new Error("This browser cannot decode this audio format."));
      }),
      15000,
      "Audio metadata took too long to load",
    );
    return Number.isFinite(audio.duration) ? audio.duration : undefined;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function computeWaveform(blob: Blob, buckets = WAVEFORM_BUCKETS): Promise<number[]> {
  const Ctx = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  // A 1-sample offline context is enough to use decodeAudioData without touching audio output.
  const ctx = new Ctx(1, 1, 44100);
  const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const len = buffer.length;
  const step = Math.max(1, Math.floor(len / buckets));
  const peaks: number[] = [];
  for (let b = 0; b < buckets; b++) {
    const start = b * step;
    const end = Math.min(len, start + step);
    let max = 0;
    // Stride through the bucket; exact per-sample scan is unnecessary for display.
    const stride = Math.max(1, Math.floor((end - start) / 512));
    for (let i = start; i < end; i += stride) {
      for (const ch of channels) {
        const v = Math.abs(ch[i]);
        if (v > max) max = v;
      }
    }
    peaks.push(max);
  }
  const top = Math.max(...peaks, 0.0001);
  return peaks.map((p) => Math.round((p / top) * 1000) / 1000);
}

export async function probeFile(file: File): Promise<ProbeResult> {
  const kind = kindFromFile(file);
  if (!kind) throw new Error("Unsupported file type. Import video, audio or image files.");
  const warnings: string[] = [];

  if (kind === "image") {
    return { kind, warnings, ...(await probeImage(file)) };
  }

  if (kind === "video") {
    const meta = await probeVideo(file);
    let waveform: number[] | undefined;
    if (file.size <= MAX_WAVEFORM_BYTES) {
      waveform = await computeWaveform(file).catch(() => undefined);
    }
    return { kind, warnings, ...meta, waveform };
  }

  const duration = await probeAudioDuration(file);
  let waveform: number[] | undefined;
  if (file.size <= MAX_WAVEFORM_BYTES) {
    try {
      waveform = await computeWaveform(file);
    } catch {
      warnings.push("Waveform could not be generated for this file.");
    }
  } else {
    warnings.push("Waveform skipped for files over 150 MB.");
  }
  return { kind, warnings, duration, waveform };
}
