"use client";

/**
 * Free "pan & zoom" (Ken Burns) clips rendered in the browser: a slow camera
 * move over a still image, encoded with WebCodecs into MP4 (or WebM where the
 * browser can't encode H.264). Nothing leaves the device.
 */

export const MOTION_MOVES = [
  { id: "zoom-in", label: "Slow push in" },
  { id: "zoom-out", label: "Slow pull out" },
  { id: "pan-right", label: "Pan right" },
  { id: "pan-left", label: "Pan left" },
  { id: "pan-up", label: "Tilt up" },
  { id: "pan-down", label: "Tilt down" },
  { id: "drift", label: "Push in and drift right" },
] as const;
export type MotionMove = (typeof MOTION_MOVES)[number]["id"];

export const MOTION_SIZES: Record<string, Record<string, [number, number]>> = {
  "720p": { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [720, 720] },
  "1080p": { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080] },
};

export interface MotionOptions {
  image: Blob;
  move: MotionMove;
  /** Seconds. */
  duration: number;
  width: number;
  height: number;
  /** How far the camera travels: 0.05 (subtle) … 0.35 (strong). */
  intensity: number;
  fps?: number;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
}

export class MotionError extends Error {}

/** True when this browser can encode video (WebCodecs). */
export function canRenderMotion(): boolean {
  return typeof window !== "undefined" && typeof window.VideoEncoder === "function";
}

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Source rectangle (in image pixels) for frame position t ∈ [0, 1]. */
export function motionRect(imgW: number, imgH: number, outW: number, outH: number, move: MotionMove, intensity: number, t: number) {
  // Largest crop of the image with the output's aspect ratio ("cover").
  const outAspect = outW / outH;
  let cw = imgW;
  let ch = imgW / outAspect;
  if (ch > imgH) {
    ch = imgH;
    cw = imgH * outAspect;
  }
  const e = ease(Math.min(1, Math.max(0, t)));
  const k = Math.min(0.35, Math.max(0.05, intensity));
  let scale = 1 + k; // >1 means a tighter crop (zoomed in)
  let dx = 0; // -1 … 1 across the free space
  let dy = 0;
  switch (move) {
    case "zoom-in":
      scale = 1 + k * e;
      break;
    case "zoom-out":
      scale = 1 + k * (1 - e);
      break;
    case "pan-right":
      dx = -1 + 2 * e;
      break;
    case "pan-left":
      dx = 1 - 2 * e;
      break;
    case "pan-up":
      dy = 1 - 2 * e;
      break;
    case "pan-down":
      dy = -1 + 2 * e;
      break;
    case "drift":
      scale = 1 + k * e;
      dx = -0.6 + 1.2 * e;
      break;
  }
  const w = cw / scale;
  const h = ch / scale;
  const cx = imgW / 2 + ((imgW - w) / 2) * dx;
  const cy = imgH / 2 + ((imgH - h) / 2) * dy;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Renders the clip and returns an MP4 (or WebM) Blob. */
export async function renderMotion(opts: MotionOptions): Promise<Blob> {
  if (!canRenderMotion()) throw new MotionError("This browser can't encode video. Use a current Chrome, Edge or Safari, or an AI provider.");
  const fps = opts.fps ?? 30;
  const { width, height } = opts;
  const frames = Math.max(1, Math.round(opts.duration * fps));
  const mb = await import("mediabunny");

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(opts.image);
  } catch {
    throw new MotionError("The image could not be read.");
  }

  const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
  const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!ctx) {
    bitmap.close();
    throw new MotionError("Could not create a drawing surface.");
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Prefer MP4 (H.264 plays everywhere); fall back to WebM where H.264 can't be encoded.
  let format: InstanceType<typeof mb.Mp4OutputFormat> | InstanceType<typeof mb.WebMOutputFormat> = new mb.Mp4OutputFormat({ fastStart: "in-memory" });
  let codec = await mb.getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), { width, height });
  if (!codec) {
    format = new mb.WebMOutputFormat();
    codec = await mb.getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), { width, height });
  }
  if (!codec) {
    bitmap.close();
    throw new MotionError(`This browser can't encode ${width}×${height} video. Try 720p.`);
  }

  const target = new mb.BufferTarget();
  const output = new mb.Output({ format, target });
  const source = new mb.CanvasSource(canvas, { codec, bitrate: mb.QUALITY_HIGH, keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: fps });

  try {
    await output.start();
    for (let i = 0; i < frames; i++) {
      if (opts.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      const r = motionRect(bitmap.width, bitmap.height, width, height, opts.move, opts.intensity, frames === 1 ? 0 : i / (frames - 1));
      ctx.drawImage(bitmap, r.x, r.y, r.w, r.h, 0, 0, width, height);
      await source.add(i / fps, 1 / fps);
      if (i % 5 === 0) opts.onProgress?.(i / frames);
    }
    await output.finalize();
  } catch (e) {
    if (output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => undefined);
    throw e;
  } finally {
    bitmap.close();
  }
  opts.onProgress?.(1);
  if (!target.buffer) throw new MotionError("The encoder produced no output.");
  return new Blob([target.buffer], { type: format instanceof mb.Mp4OutputFormat ? "video/mp4" : "video/webm" });
}
