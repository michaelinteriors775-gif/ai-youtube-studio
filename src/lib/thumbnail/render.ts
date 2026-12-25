/**
 * Draws a ThumbnailDoc onto any 2D canvas. The same function is used for the
 * editor canvas, the small previews and the exported file.
 */

import { FONTS, THUMB_H, THUMB_W, type FontId, type ImageLayer, type Layer, type ShapeLayer, type TextLayer, type ThumbnailDoc } from "./model";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type ImageSource = { source: CanvasImageSource; width: number; height: number };

export interface DrawOptions {
  /** Output pixels per canvas unit (1 = 1280×720). */
  scale: number;
  /** Loaded images by asset id; "missing" when the asset no longer exists. */
  images: Map<string, ImageSource | "missing">;
  /** CSS font-family string for each font id. */
  fonts: Record<FontId, string>;
  /** Draw placeholders for missing or loading images (editor only). */
  placeholders: boolean;
}

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/* ---------------------------------- Text ---------------------------------- */

interface Word {
  text: string;
  accent: boolean;
  width: number;
}

export interface TextLayout {
  lines: { words: Word[]; width: number }[];
  lineHeight: number;
  height: number;
  font: string;
}

const fontWeight = (id: FontId) => FONTS.find((f) => f.id === id)?.weight ?? 400;

/** Splits text into words, tracking *accent* spans, and wraps them to the layer width. */
export function layoutText(ctx: Ctx, layer: TextLayer, fonts: Record<FontId, string>): TextLayout {
  const font = `${fontWeight(layer.font)} ${layer.size}px ${fonts[layer.font]}`;
  ctx.font = font;
  const space = ctx.measureText(" ").width;
  const source = layer.uppercase ? layer.text.toUpperCase() : layer.text;
  const lines: TextLayout["lines"] = [];
  let accent = false;
  for (const para of source.split("\n")) {
    const words: Word[] = [];
    for (const raw of para.split(/\s+/).filter(Boolean)) {
      // A word may open and/or close an accent span: *word*, *two, words*.
      let t = raw;
      let opens = false;
      let closes = false;
      if (t.startsWith("*")) {
        opens = true;
        t = t.slice(1);
      }
      if (t.endsWith("*")) {
        closes = true;
        t = t.slice(0, -1);
      }
      if (opens) accent = true;
      if (t) words.push({ text: t, accent, width: ctx.measureText(t).width });
      if (closes) accent = false;
    }
    let line: Word[] = [];
    let width = 0;
    for (const w of words) {
      const next = line.length ? width + space + w.width : w.width;
      if (line.length && next > layer.w) {
        lines.push({ words: line, width });
        line = [w];
        width = w.width;
      } else {
        line.push(w);
        width = next;
      }
    }
    lines.push({ words: line, width });
  }
  const lineHeight = layer.size * layer.lineHeight;
  return { lines, lineHeight, height: Math.max(lineHeight, lines.length * lineHeight), font };
}

function shadowOn(ctx: Ctx, strength: number, scale: number) {
  ctx.shadowColor = `rgba(0,0,0,${(0.85 * strength).toFixed(3)})`;
  ctx.shadowBlur = 28 * strength * scale;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 6 * strength * scale;
}

function shadowOff(ctx: Ctx) {
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Text box height including the background box padding. */
function textBoxHeight(layout: TextLayout, layer: TextLayer) {
  return layout.height + (layer.box ? layer.size * 0.3 : 0);
}

function drawText(ctx: Ctx, layer: TextLayer, opts: DrawOptions): number {
  const layout = layoutText(ctx, layer, opts.fonts);
  const pad = layer.box ? layer.size * 0.15 : 0;
  const h = textBoxHeight(layout, layer);
  if (layer.box) {
    if (layer.shadow) shadowOn(ctx, layer.shadow, opts.scale);
    ctx.fillStyle = hexA(layer.boxColor, layer.boxOpacity);
    ctx.fillRect(-layer.w / 2, -h / 2, layer.w, h);
    shadowOff(ctx);
  }
  ctx.font = layout.font;
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  const space = ctx.measureText(" ").width;
  // Baseline sits about 0.8 of the line height down for these display faces.
  let y = -h / 2 + pad + layout.lineHeight * 0.82;
  for (const line of layout.lines) {
    let x = layer.align === "left" ? -layer.w / 2 : layer.align === "right" ? layer.w / 2 - line.width : -line.width / 2;
    for (const w of line.words) {
      // Shadow on the first pass only, so it isn't drawn twice.
      if (layer.shadow) shadowOn(ctx, layer.shadow, opts.scale);
      if (layer.stroke > 0) {
        ctx.lineWidth = layer.stroke * 2;
        ctx.strokeStyle = layer.strokeColor;
        ctx.strokeText(w.text, x, y);
        shadowOff(ctx);
      }
      ctx.fillStyle = w.accent ? layer.accent : layer.color;
      ctx.fillText(w.text, x, y);
      shadowOff(ctx);
      x += w.width + space;
    }
    y += layout.lineHeight;
  }
  return h;
}

/* ---------------------------------- Shapes ---------------------------------- */

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rr);
}

function shapePath(ctx: Ctx, l: ShapeLayer) {
  const { w, h } = l;
  if (l.shape === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (l.shape === "arrow") {
    // Points right: a shaft and a head filling the box.
    const head = Math.min(w * 0.45, h * 1.1);
    const shaft = h * 0.36;
    ctx.beginPath();
    ctx.moveTo(-w / 2, -shaft / 2);
    ctx.lineTo(w / 2 - head, -shaft / 2);
    ctx.lineTo(w / 2 - head, -h / 2);
    ctx.lineTo(w / 2, 0);
    ctx.lineTo(w / 2 - head, h / 2);
    ctx.lineTo(w / 2 - head, shaft / 2);
    ctx.lineTo(-w / 2, shaft / 2);
    ctx.closePath();
  } else {
    roundRect(ctx, -w / 2, -h / 2, w, h, l.radius);
  }
}

function drawShape(ctx: Ctx, l: ShapeLayer, opts: DrawOptions) {
  shapePath(ctx, l);
  if (l.shadow) shadowOn(ctx, l.shadow, opts.scale);
  if (l.fillOpacity > 0) {
    ctx.fillStyle = hexA(l.fill, l.fillOpacity);
    ctx.fill();
    shadowOff(ctx);
  }
  if (l.stroke > 0) {
    ctx.lineWidth = l.stroke;
    ctx.lineJoin = "round";
    ctx.strokeStyle = l.strokeColor;
    // Keep the outline inside the box.
    ctx.save();
    ctx.clip();
    ctx.lineWidth = l.stroke * 2;
    ctx.stroke();
    ctx.restore();
  }
  shadowOff(ctx);
}

/* ---------------------------------- Images ---------------------------------- */

/** Where the image lands inside the layer box (layer-local, origin at the box's top left). */
export function imagePlacement(l: ImageLayer, iw: number, ih: number) {
  const s = (l.fit === "cover" ? Math.max(l.w / iw, l.h / ih) : Math.min(l.w / iw, l.h / ih)) * l.zoom;
  const dw = iw * s;
  const dh = ih * s;
  return { dx: (l.w - dw) * l.focusX, dy: (l.h - dh) * l.focusY, dw, dh };
}

function makeCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function drawImageLayer(ctx: Ctx, l: ImageLayer, opts: DrawOptions) {
  const img = l.assetId ? opts.images.get(l.assetId) : undefined;
  if (!img || img === "missing") {
    if (!opts.placeholders) return;
    ctx.fillStyle = "rgba(40,40,48,0.9)";
    ctx.fillRect(-l.w / 2, -l.h / 2, l.w, l.h);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.font = `500 ${Math.max(14, Math.min(36, l.w / 14))}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(!l.assetId ? "Choose an image" : img === "missing" ? "Image missing" : "Loading…", 0, 0);
    ctx.textAlign = "start";
    return;
  }
  // Render the layer on its own canvas, then draw that with the shadow, so the
  // shadow follows transparent cut-outs rather than the box.
  const k = opts.scale;
  const cw = Math.max(1, Math.ceil(l.w * k));
  const ch = Math.max(1, Math.ceil(l.h * k));
  const off = makeCanvas(cw, ch);
  const o = off.getContext("2d") as Ctx | null;
  if (!o) return;
  o.scale(k, k);
  roundRect(o, 0, 0, l.w, l.h, l.radius);
  o.save();
  o.clip();
  const filters = [
    l.brightness !== 1 ? `brightness(${l.brightness})` : "",
    l.contrast !== 1 ? `contrast(${l.contrast})` : "",
    l.saturation !== 1 ? `saturate(${l.saturation})` : "",
    l.blur > 0 ? `blur(${l.blur * k}px)` : "",
  ].filter(Boolean);
  if (filters.length) o.filter = filters.join(" ");
  const p = imagePlacement(l, img.width, img.height);
  if (l.flip) {
    o.translate(l.w, 0);
    o.scale(-1, 1);
  }
  o.drawImage(img.source, p.dx, p.dy, p.dw, p.dh);
  o.restore();
  if (l.stroke > 0) {
    roundRect(o, 0, 0, l.w, l.h, l.radius);
    o.save();
    o.clip();
    o.lineWidth = l.stroke * 2;
    o.strokeStyle = l.strokeColor;
    o.stroke();
    o.restore();
  }
  if (l.shadow) shadowOn(ctx, l.shadow, k);
  ctx.drawImage(off as CanvasImageSource, -l.w / 2, -l.h / 2, l.w, l.h);
  shadowOff(ctx);
}

/* ---------------------------------- Document ---------------------------------- */

/** Box of each layer in canvas units; text layers report their measured height. */
export function layerBounds(ctx: Ctx, l: Layer, fonts: Record<FontId, string>): Bounds {
  if (l.type !== "text") return { x: l.x, y: l.y, w: l.w, h: l.h };
  const h = textBoxHeight(layoutText(ctx, l, fonts), l);
  return { x: l.x, y: l.y, w: l.w, h };
}

export function drawThumbnail(ctx: Ctx, doc: ThumbnailDoc, opts: DrawOptions): Map<string, Bounds> {
  const bounds = new Map<string, Bounds>();
  ctx.save();
  ctx.setTransform(opts.scale, 0, 0, opts.scale, 0, 0);
  const bg = doc.background;
  if (bg.kind === "gradient") {
    const a = (bg.angle * Math.PI) / 180;
    const r = Math.hypot(THUMB_W, THUMB_H) / 2;
    const cx = THUMB_W / 2;
    const cy = THUMB_H / 2;
    const g = ctx.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    g.addColorStop(0, bg.color);
    g.addColorStop(1, bg.color2);
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = bg.color;
  }
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);

  for (const l of doc.layers) {
    const b = layerBounds(ctx, l, opts.fonts);
    bounds.set(l.id, b);
    if (l.hidden || l.opacity <= 0) continue;
    ctx.save();
    ctx.globalAlpha = l.opacity;
    // Text boxes grow downwards from their top edge.
    ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
    if (l.rotation) ctx.rotate((l.rotation * Math.PI) / 180);
    if (l.type === "image") drawImageLayer(ctx, l, opts);
    else if (l.type === "shape") drawShape(ctx, l, opts);
    else drawText(ctx, l, opts);
    ctx.restore();
  }
  ctx.restore();
  return bounds;
}

/** True when the point (canvas units) is inside the layer's rotated box. */
export function hitTest(b: Bounds, rotation: number, px: number, py: number): boolean {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const a = (-rotation * Math.PI) / 180;
  const dx = px - cx;
  const dy = py - cy;
  const lx = dx * Math.cos(a) - dy * Math.sin(a);
  const ly = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2;
}

/** Reads the CSS font families defined by next/font (see app/layout.tsx). */
export function readFonts(): Record<FontId, string> {
  const style = getComputedStyle(document.body);
  const out = {} as Record<FontId, string>;
  for (const f of FONTS) out[f.id] = style.getPropertyValue(f.cssVar).trim() || "sans-serif";
  return out;
}

/** Waits until the thumbnail fonts can be used on a canvas. */
export async function loadFonts(fonts: Record<FontId, string>): Promise<void> {
  if (!("fonts" in document)) return;
  await Promise.all(FONTS.map((f) => document.fonts.load(`${f.weight} 64px ${fonts[f.id]}`).catch(() => [])));
}
