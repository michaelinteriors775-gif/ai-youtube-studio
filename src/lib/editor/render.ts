/**
 * Draws one frame of the timeline onto a 2D canvas. The preview and the
 * exporter both use this, so what you see is what gets rendered. Frames for
 * video clips come from the caller (video elements in the preview, decoded
 * frames during export).
 */

import { motionRect } from "@/lib/video/motion";
import { clipEnd, FILTERS, previousOnTrack, type TextClip, type TimelineDoc, type VisualClip } from "./model";

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface Frame {
  image: CanvasImageSource;
  width: number;
  height: number;
}

/** A visual clip needed at a time, and the time within its source. */
export interface FrameNeed {
  clip: VisualClip;
  /** Seconds into the source video (clamped to it by the provider). */
  sourceTime: number;
}

export interface RenderOptions {
  /** Font family for text (the app's own font in the preview and export). */
  fontFamily: string;
  /** Draw "missing media" boxes (preview only; export leaves gaps). */
  showMissing: boolean;
}

export const SIZES: Record<"720p" | "1080p" | "2160p", Record<"16:9" | "9:16" | "1:1", [number, number]>> = {
  "720p": { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [720, 720] },
  "1080p": { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080] },
  "2160p": { "16:9": [3840, 2160], "9:16": [2160, 3840], "1:1": [2160, 2160] },
};

const easeIO = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function visualTrackOrder(doc: TimelineDoc) {
  // Tracks higher in the list are drawn on top, so draw from the bottom up.
  return doc.tracks.filter((t) => t.kind === "visual" && !t.hidden).reverse();
}

/** Which visual clips must be drawn at time t (crossfades and slides also need the outgoing clip). */
export function framesNeeded(doc: TimelineDoc, t: number): FrameNeed[] {
  const out: FrameNeed[] = [];
  for (const track of visualTrackOrder(doc)) {
    for (const c of doc.clips) {
      if (c.type !== "visual" || c.trackId !== track.id || t < c.start || t >= clipEnd(c)) continue;
      const tr = c.transition;
      if ((tr.kind === "crossfade" || tr.kind === "slide") && t < c.start + tr.duration) {
        const prev = previousOnTrack(doc, c);
        if (prev) out.push({ clip: prev, sourceTime: prev.in + (t - prev.start) });
      }
      out.push({ clip: c, sourceTime: c.in + (t - c.start) });
    }
  }
  return out;
}

function drawMedia(ctx: Ctx2D, clip: VisualClip, frame: Frame, W: number, H: number, localT: number, dx = 0, alpha = 1, clipX: [number, number] | null = null) {
  ctx.save();
  ctx.globalAlpha = alpha * clip.opacity;
  const filter = FILTERS.find((f) => f.id === clip.filter)?.css ?? "none";
  if (filter !== "none" && "filter" in ctx) ctx.filter = filter;
  if (clipX) {
    ctx.beginPath();
    ctx.rect(clipX[0], 0, clipX[1] - clipX[0], H);
    ctx.clip();
  }
  if (clip.media === "image" && clip.motion) {
    const [a, b] = clip.motionSpan;
    const p = a + (b - a) * Math.min(1, Math.max(0, localT / clip.duration));
    const r = motionRect(frame.width, frame.height, W, H, clip.motion, clip.intensity, p);
    ctx.drawImage(frame.image, r.x, r.y, r.w, r.h, dx, 0, W, H);
  } else {
    const scale = clip.fit === "cover" ? Math.max(W / frame.width, H / frame.height) : Math.min(W / frame.width, H / frame.height);
    const w = frame.width * scale;
    const h = frame.height * scale;
    ctx.drawImage(frame.image, dx + (W - w) / 2, (H - h) / 2, w, h);
  }
  ctx.restore();
}

function drawMissing(ctx: Ctx2D, W: number, H: number, font: string) {
  ctx.save();
  ctx.fillStyle = "#2a1414";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#f3a3a3";
  ctx.font = `600 ${Math.round(H * 0.04)}px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("Missing media", W / 2, H / 2);
  ctx.restore();
}

/* ------------------------------------ Text ------------------------------------ */

function wrap(ctx: Ctx2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(test).width > maxWidth) {
        lines.push(line);
        line = word;
      } else line = test;
    }
    lines.push(line);
  }
  return lines;
}

function roundRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Index of the word being spoken at local time t, timed by character count. */
export function wordAt(text: string, t: number, duration: number): number {
  const words = text.split(/\s+/).filter(Boolean);
  const total = words.reduce((n, w) => n + w.length + 1, 0);
  let acc = 0;
  for (let i = 0; i < words.length; i++) {
    acc += words[i].length + 1;
    if ((acc / total) * duration >= t) return i;
  }
  return words.length - 1;
}

export function drawText(ctx: Ctx2D, clip: TextClip, W: number, H: number, localT: number, font: string) {
  const short = Math.min(W, H);
  const base = clip.style === "title" ? short * 0.085 : clip.style === "lower-third" ? short * 0.045 : short * 0.05;
  const size = Math.round(base * clip.size);
  const weight = clip.style === "caption" ? 600 : 700;
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textBaseline = "top";
  const maxW = clip.style === "lower-third" ? W * 0.6 : W * 0.84;
  const lines = wrap(ctx, clip.text, maxW).slice(0, clip.style === "title" ? 6 : 3);
  const lh = size * 1.25;
  const blockH = lines.length * lh;
  const pad = size * 0.4;
  // Short fade so text doesn't pop.
  const fade = Math.min(0.15, clip.duration / 4);
  ctx.globalAlpha = Math.min(1, localT / fade, (clip.duration - localT) / fade);
  const widths = lines.map((l) => ctx.measureText(l).width);
  const blockW = Math.max(...widths, 0);
  let x: number;
  let y: number;
  if (clip.style === "title") {
    x = W / 2;
    y = (H - blockH) / 2;
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = size * 0.25;
  } else if (clip.style === "lower-third") {
    x = W * 0.06;
    y = H * 0.78 - blockH;
    ctx.fillStyle = "rgba(10,10,12,0.72)";
    roundRect(ctx, x - pad, y - pad, blockW + pad * 2, blockH + pad * 2, size * 0.25);
    ctx.fill();
    ctx.fillStyle = "#ff8a3d";
    ctx.fillRect(x - pad, y - pad, size * 0.18, blockH + pad * 2);
  } else {
    x = W / 2;
    y = H * (H > W ? 0.7 : 0.86) - blockH;
    ctx.fillStyle = "rgba(0,0,0,0.62)";
    roundRect(ctx, x - blockW / 2 - pad, y - pad * 0.6, blockW + pad * 2, blockH + pad * 1.2, size * 0.25);
    ctx.fill();
  }
  ctx.textAlign = clip.style === "lower-third" ? "left" : "center";
  const current = clip.highlight && clip.style === "caption" ? wordAt(clip.text, localT, clip.duration) : -1;
  let wordIndex = 0;
  lines.forEach((line, i) => {
    const ly = y + i * lh;
    if (current < 0) {
      ctx.fillStyle = clip.color;
      ctx.fillText(line, x, ly);
      return;
    }
    // Word by word, so the spoken word can be coloured.
    const words = line.split(" ");
    let wx = x - ctx.measureText(line).width / 2;
    ctx.textAlign = "left";
    for (const w of words) {
      ctx.fillStyle = wordIndex === current ? "#ffd84d" : clip.color;
      ctx.fillText(w, wx, ly);
      wx += ctx.measureText(`${w} `).width;
      wordIndex++;
    }
  });
  ctx.restore();
}

/* ------------------------------------ Frame ------------------------------------ */

/**
 * Draws the frame at time t. `frameFor` returns the picture for a clip (an
 * image, or the video frame for its source time), null while it loads, or
 * "missing" when the media is gone.
 */
export function drawFrame(ctx: Ctx2D, W: number, H: number, doc: TimelineDoc, t: number, frameFor: (clip: VisualClip) => Frame | null | "missing", opts: RenderOptions) {
  ctx.save();
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  for (const track of visualTrackOrder(doc)) {
    const active = doc.clips
      .filter((c): c is VisualClip => c.type === "visual" && c.trackId === track.id && t >= c.start && t < clipEnd(c))
      .sort((a, b) => a.start - b.start);
    for (const c of active) {
      const local = t - c.start;
      const frame = frameFor(c);
      if (!frame || frame === "missing") {
        if (frame === "missing" && opts.showMissing) drawMissing(ctx, W, H, opts.fontFamily);
        continue;
      }
      const tr = c.transition;
      const inT = tr.kind !== "none" && local < tr.duration ? easeIO(local / tr.duration) : 1;
      const outT = c.fadeOut > 0 && clipEnd(c) - t < c.fadeOut ? (clipEnd(c) - t) / c.fadeOut : 1;
      if (inT < 1 && (tr.kind === "crossfade" || tr.kind === "slide")) {
        const prev = previousOnTrack(doc, c);
        const got = prev ? frameFor(prev) : null;
        const pf = got === "missing" ? null : got;
        if (prev && pf && t >= clipEnd(prev)) {
          // The outgoing clip has ended: keep showing it (last frame / end of move) under the transition.
          drawMedia(ctx, prev, pf, W, H, prev.duration, tr.kind === "slide" ? -W * inT : 0);
        } else if (prev && pf && tr.kind === "slide") {
          drawMedia(ctx, prev, pf, W, H, t - prev.start, -W * inT);
        }
      }
      if (tr.kind === "slide" && inT < 1) drawMedia(ctx, c, frame, W, H, local, W * (1 - inT), outT);
      else if (tr.kind === "wipe" && inT < 1) drawMedia(ctx, c, frame, W, H, local, 0, outT, [0, W * inT]);
      else if (tr.kind === "fade" || tr.kind === "crossfade") drawMedia(ctx, c, frame, W, H, local, 0, inT * outT);
      else drawMedia(ctx, c, frame, W, H, local, 0, outT);
    }
  }

  for (const track of doc.tracks.filter((x) => x.kind === "text" && !x.hidden).reverse()) {
    for (const c of doc.clips) {
      if (c.type === "text" && c.trackId === track.id && t >= c.start && t < clipEnd(c) && c.text.trim()) drawText(ctx, c, W, H, t - c.start, opts.fontFamily);
    }
  }
  ctx.restore();
}
