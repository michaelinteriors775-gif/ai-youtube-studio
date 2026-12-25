/**
 * Thumbnail document: a 1280×720 canvas of layers drawn bottom to top.
 * Pure data and operations; drawing is in render.ts.
 */

import { newId } from "@/lib/format";

export const THUMB_W = 1280;
export const THUMB_H = 720;
/** YouTube's upload limit for custom thumbnails. */
export const THUMB_MAX_BYTES = 2 * 1024 * 1024;

export const FONTS = [
  { id: "anton", label: "Anton (condensed)", cssVar: "--font-anton", weight: 400 },
  { id: "bebas", label: "Bebas Neue", cssVar: "--font-bebas", weight: 400 },
  { id: "sans", label: "Instrument Sans Bold", cssVar: "--font-instrument", weight: 700 },
  { id: "serif", label: "Instrument Serif", cssVar: "--font-instrument-serif", weight: 400 },
] as const;
export type FontId = (typeof FONTS)[number]["id"];

export const SWATCHES = ["#ffffff", "#111111", "#ffd400", "#ff3b30", "#ff7a00", "#34c759", "#0a84ff", "#bf5af2", "#ff2d92", "#8e8e93"];

interface LayerBase {
  id: string;
  name: string;
  /** Box in canvas pixels (1280×720 space), before rotation. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, around the box centre. */
  rotation: number;
  opacity: number;
  hidden: boolean;
  locked: boolean;
  /** Drop shadow strength 0..1. */
  shadow: number;
}

export interface ImageLayer extends LayerBase {
  type: "image";
  assetId: string | null;
  fit: "cover" | "contain";
  /** Extra zoom on top of the fit (1..4). */
  zoom: number;
  /** Which part of the image stays in view when it is cropped (0..1). */
  focusX: number;
  focusY: number;
  brightness: number;
  contrast: number;
  saturation: number;
  blur: number;
  flip: boolean;
  radius: number;
  stroke: number;
  strokeColor: string;
}

export interface TextLayer extends LayerBase {
  type: "text";
  /** Words wrapped in *asterisks* are drawn in the accent colour. */
  text: string;
  font: FontId;
  size: number;
  color: string;
  accent: string;
  align: "left" | "center" | "right";
  uppercase: boolean;
  lineHeight: number;
  stroke: number;
  strokeColor: string;
  box: boolean;
  boxColor: string;
  boxOpacity: number;
}

export interface ShapeLayer extends LayerBase {
  type: "shape";
  shape: "rect" | "ellipse" | "arrow";
  fill: string;
  /** 0 hides the fill (outline only). */
  fillOpacity: number;
  stroke: number;
  strokeColor: string;
  radius: number;
}

export type Layer = ImageLayer | TextLayer | ShapeLayer;

export interface ThumbBackground {
  kind: "solid" | "gradient";
  color: string;
  color2: string;
  /** Gradient direction in degrees (0 = left to right). */
  angle: number;
}

export interface ThumbnailDoc {
  version: 1;
  background: ThumbBackground;
  layers: Layer[];
  updatedAt: number;
}

/* -------------------------------- Constructors -------------------------------- */

const base = (name: string, box: Partial<LayerBase> = {}): LayerBase => ({
  id: newId("lyr"),
  name,
  x: 0,
  y: 0,
  w: THUMB_W,
  h: THUMB_H,
  rotation: 0,
  opacity: 1,
  hidden: false,
  locked: false,
  shadow: 0,
  ...box,
});

export function imageLayer(assetId: string | null, box: Partial<LayerBase> = {}, extra: Partial<ImageLayer> = {}): ImageLayer {
  return {
    ...base("Image", box),
    type: "image",
    assetId,
    fit: "cover",
    zoom: 1,
    focusX: 0.5,
    focusY: 0.5,
    brightness: 1,
    contrast: 1,
    saturation: 1,
    blur: 0,
    flip: false,
    radius: 0,
    stroke: 0,
    strokeColor: "#ffffff",
    ...extra,
  };
}

export function textLayer(text: string, box: Partial<LayerBase> = {}, extra: Partial<TextLayer> = {}): TextLayer {
  return {
    ...base("Text", { x: 80, y: 80, w: 700, h: 200, shadow: 0.6, ...box }),
    type: "text",
    text,
    font: "anton",
    size: 120,
    color: "#ffffff",
    accent: "#ffd400",
    align: "left",
    uppercase: true,
    lineHeight: 1.02,
    stroke: 0,
    strokeColor: "#000000",
    box: false,
    boxColor: "#000000",
    boxOpacity: 0.7,
    ...extra,
  };
}

export function shapeLayer(shape: ShapeLayer["shape"], box: Partial<LayerBase> = {}, extra: Partial<ShapeLayer> = {}): ShapeLayer {
  return {
    ...base(shape === "arrow" ? "Arrow" : shape === "ellipse" ? "Circle" : "Box", { x: 490, y: 210, w: 300, h: 300, ...box }),
    type: "shape",
    shape,
    fill: shape === "arrow" ? "#ff3b30" : "#ffd400",
    fillOpacity: shape === "ellipse" ? 0 : 1,
    stroke: shape === "ellipse" ? 14 : 0,
    strokeColor: "#ff3b30",
    radius: 0,
    ...extra,
  };
}

export function emptyThumbnail(): ThumbnailDoc {
  return { version: 1, background: { kind: "gradient", color: "#16161c", color2: "#2b2b38", angle: 135 }, layers: [], updatedAt: Date.now() };
}

/* -------------------------------- Normalising -------------------------------- */

const num = (v: unknown, d: number, min = -Infinity, max = Infinity) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const str = (v: unknown, d: string, max = 200) => (typeof v === "string" ? v.slice(0, max) : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const color = (v: unknown, d: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
const oneOf = <T extends string>(v: unknown, opts: readonly T[], d: T): T => (opts.includes(v as T) ? (v as T) : d);

function normalizeBase(r: Record<string, unknown>, d: LayerBase): LayerBase {
  return {
    id: str(r.id, d.id, 40) || d.id,
    name: str(r.name, d.name, 80),
    x: num(r.x, d.x, -4000, 4000),
    y: num(r.y, d.y, -4000, 4000),
    w: num(r.w, d.w, 4, 8000),
    h: num(r.h, d.h, 4, 8000),
    rotation: num(r.rotation, 0, -360, 360),
    opacity: num(r.opacity, 1, 0, 1),
    hidden: bool(r.hidden, false),
    locked: bool(r.locked, false),
    shadow: num(r.shadow, d.shadow, 0, 1),
  };
}

function normalizeLayer(raw: unknown): Layer | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.type === "image") {
    const d = imageLayer(null);
    return {
      ...d,
      ...normalizeBase(r, d),
      type: "image",
      assetId: typeof r.assetId === "string" ? r.assetId.slice(0, 40) : null,
      fit: oneOf(r.fit, ["cover", "contain"] as const, "cover"),
      zoom: num(r.zoom, 1, 1, 4),
      focusX: num(r.focusX, 0.5, 0, 1),
      focusY: num(r.focusY, 0.5, 0, 1),
      brightness: num(r.brightness, 1, 0, 2),
      contrast: num(r.contrast, 1, 0, 2),
      saturation: num(r.saturation, 1, 0, 2),
      blur: num(r.blur, 0, 0, 40),
      flip: bool(r.flip, false),
      radius: num(r.radius, 0, 0, 400),
      stroke: num(r.stroke, 0, 0, 60),
      strokeColor: color(r.strokeColor, "#ffffff"),
    };
  }
  if (r.type === "text") {
    const d = textLayer("");
    return {
      ...d,
      ...normalizeBase(r, d),
      type: "text",
      text: str(r.text, "", 300),
      font: oneOf(r.font, FONTS.map((f) => f.id), "anton"),
      size: num(r.size, 120, 12, 400),
      color: color(r.color, "#ffffff"),
      accent: color(r.accent, "#ffd400"),
      align: oneOf(r.align, ["left", "center", "right"] as const, "left"),
      uppercase: bool(r.uppercase, true),
      lineHeight: num(r.lineHeight, 1.02, 0.7, 2),
      stroke: num(r.stroke, 0, 0, 40),
      strokeColor: color(r.strokeColor, "#000000"),
      box: bool(r.box, false),
      boxColor: color(r.boxColor, "#000000"),
      boxOpacity: num(r.boxOpacity, 0.7, 0, 1),
    };
  }
  if (r.type === "shape") {
    const shape = oneOf(r.shape, ["rect", "ellipse", "arrow"] as const, "rect");
    const d = shapeLayer(shape);
    return {
      ...d,
      ...normalizeBase(r, d),
      type: "shape",
      shape,
      fill: color(r.fill, d.fill),
      fillOpacity: num(r.fillOpacity, d.fillOpacity, 0, 1),
      stroke: num(r.stroke, d.stroke, 0, 60),
      strokeColor: color(r.strokeColor, d.strokeColor),
      radius: num(r.radius, 0, 0, 400),
    };
  }
  return null;
}

export function normalizeThumbnail(raw: unknown): ThumbnailDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const bg = (r.background && typeof r.background === "object" ? r.background : {}) as Record<string, unknown>;
  const d = emptyThumbnail();
  const layers = (Array.isArray(r.layers) ? r.layers : []).slice(0, 60).map(normalizeLayer).filter((l): l is Layer => !!l);
  const ids = new Set<string>();
  for (const l of layers) {
    if (ids.has(l.id)) l.id = newId("lyr");
    ids.add(l.id);
  }
  return {
    version: 1,
    background: {
      kind: oneOf(bg.kind, ["solid", "gradient"] as const, d.background.kind),
      color: color(bg.color, d.background.color),
      color2: color(bg.color2, d.background.color2),
      angle: num(bg.angle, d.background.angle, -360, 360),
    },
    layers,
    updatedAt: num(r.updatedAt, Date.now()),
  };
}

/* --------------------------------- Operations --------------------------------- */

export function updateLayer(doc: ThumbnailDoc, id: string, patch: Partial<Layer>): ThumbnailDoc {
  return { ...doc, layers: doc.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)) };
}

export function addLayer(doc: ThumbnailDoc, layer: Layer): ThumbnailDoc {
  return { ...doc, layers: [...doc.layers, layer] };
}

export function removeLayers(doc: ThumbnailDoc, ids: string[]): ThumbnailDoc {
  return { ...doc, layers: doc.layers.filter((l) => !ids.includes(l.id)) };
}

export function duplicateLayer(doc: ThumbnailDoc, id: string): { doc: ThumbnailDoc; newId: string | null } {
  const i = doc.layers.findIndex((l) => l.id === id);
  if (i < 0) return { doc, newId: null };
  const copy = { ...doc.layers[i], id: newId("lyr"), name: `${doc.layers[i].name} copy`, x: doc.layers[i].x + 24, y: doc.layers[i].y + 24 } as Layer;
  const layers = [...doc.layers];
  layers.splice(i + 1, 0, copy);
  return { doc: { ...doc, layers }, newId: copy.id };
}

/** Moves a layer up (towards the front) or down the stack; "front"/"back" go to the ends. */
export function reorderLayer(doc: ThumbnailDoc, id: string, to: "up" | "down" | "front" | "back"): ThumbnailDoc {
  const i = doc.layers.findIndex((l) => l.id === id);
  if (i < 0) return doc;
  const layers = [...doc.layers];
  const [l] = layers.splice(i, 1);
  const j = to === "front" ? layers.length : to === "back" ? 0 : to === "up" ? Math.min(layers.length, i + 1) : Math.max(0, i - 1);
  layers.splice(j, 0, l);
  return { ...doc, layers };
}

export function imageRefs(doc: ThumbnailDoc): string[] {
  return [...new Set(doc.layers.flatMap((l) => (l.type === "image" && l.assetId ? [l.assetId] : [])))];
}

/* --------------------------------- Templates --------------------------------- */

export interface TemplateInput {
  title: string;
  /** Main picture, e.g. the first scene image. */
  image: string | null;
  /** Second picture for comparison layouts. */
  image2: string | null;
}

export interface Template {
  id: string;
  label: string;
  description: string;
  build: (input: TemplateInput) => ThumbnailDoc;
}

/** Keeps titles short enough for a thumbnail: the first few words, with the last one accented. */
export function punchyText(title: string, maxWords = 5): string {
  const words = title
    .replace(/[|:–—-].*$/, "")
    .replace(/[^\p{L}\p{N}'’?! ]+/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, maxWords);
  if (!words.length) return "*Your title*";
  if (words.length === 1) return `*${words[0]}*`;
  return `${words.slice(0, -1).join(" ")} *${words[words.length - 1]}*`;
}

const doc = (layers: Layer[], background?: Partial<ThumbBackground>): ThumbnailDoc => ({ ...emptyThumbnail(), background: { ...emptyThumbnail().background, ...background }, layers });

export const TEMPLATES: Template[] = [
  {
    id: "text-left",
    label: "Bold text left",
    description: "Picture fills the frame, darkened on the left behind large text.",
    build: ({ title, image }) =>
      doc([
        imageLayer(image, { name: "Background" }),
        shapeLayer("rect", { name: "Shade", x: 0, y: 0, w: 760, h: THUMB_H }, { fill: "#000000", fillOpacity: 0.55, stroke: 0 }),
        textLayer(punchyText(title, 4), { name: "Title", x: 64, y: 150, w: 640, h: 420 }, { size: 150 }),
      ]),
  },
  {
    id: "band-bottom",
    label: "Caption band",
    description: "Full picture with a solid band of text along the bottom.",
    build: ({ title, image }) =>
      doc([
        imageLayer(image, { name: "Background" }),
        textLayer(punchyText(title, 6), { name: "Title", x: 0, y: 520, w: THUMB_W, h: 200 }, { size: 96, align: "center", box: true, boxColor: "#000000", boxOpacity: 0.82, shadow: 0 }),
      ]),
  },
  {
    id: "center-title",
    label: "Centred headline",
    description: "Blurred, darkened picture with one big centred line.",
    build: ({ title, image }) =>
      doc([
        imageLayer(image, { name: "Background" }, { blur: 6, brightness: 0.6 }),
        textLayer(punchyText(title, 4), { name: "Title", x: 90, y: 200, w: 1100, h: 320 }, { size: 170, align: "center", stroke: 6 }),
      ]),
  },
  {
    id: "split",
    label: "Side by side",
    description: "Two pictures split down the middle with a VS badge.",
    build: ({ title, image, image2 }) =>
      doc([
        imageLayer(image, { name: "Left", x: 0, y: 0, w: 640, h: THUMB_H }),
        imageLayer(image2 ?? image, { name: "Right", x: 640, y: 0, w: 640, h: THUMB_H }),
        shapeLayer("rect", { name: "Divider", x: 632, y: 0, w: 16, h: THUMB_H }, { fill: "#ffffff", stroke: 0 }),
        shapeLayer("ellipse", { name: "Badge", x: 560, y: 280, w: 160, h: 160 }, { fill: "#ff3b30", fillOpacity: 1, stroke: 8, strokeColor: "#ffffff" }),
        textLayer("VS", { name: "VS", x: 560, y: 300, w: 160, h: 120, shadow: 0 }, { size: 96, align: "center" }),
        textLayer(punchyText(title, 4), { name: "Title", x: 40, y: 560, w: 1200, h: 140 }, { size: 90, align: "center", stroke: 5 }),
      ]),
  },
  {
    id: "frame",
    label: "Framed picture",
    description: "Coloured background with a tilted, framed picture and a label.",
    build: ({ title, image }) =>
      doc(
        [
          imageLayer(image, { name: "Picture", x: 560, y: 90, w: 640, h: 480, rotation: 3, shadow: 0.8 }, { radius: 24, stroke: 12 }),
          textLayer(punchyText(title, 4), { name: "Title", x: 60, y: 140, w: 520, h: 440 }, { size: 120, color: "#111111", accent: "#ff3b30", shadow: 0 }),
          shapeLayer("arrow", { name: "Arrow", x: 430, y: 470, w: 200, h: 110, rotation: -20 }, { fill: "#ff3b30" }),
        ],
        { kind: "solid", color: "#ffd400" },
      ),
  },
];
