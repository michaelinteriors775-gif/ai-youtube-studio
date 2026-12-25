/**
 * Timeline model for the Video Editor: plain data plus pure operations.
 * Every operation returns a new document, so undo/redo is a stack of documents.
 * Times are in seconds.
 */

import { newId } from "@/lib/format";

export const MOTION_IDS = ["zoom-in", "zoom-out", "pan-right", "pan-left", "pan-up", "pan-down", "drift"] as const;
export type ClipMotion = (typeof MOTION_IDS)[number];

export type TrackKind = "visual" | "audio" | "text";
/** Tracks the assembler manages, so "Update narration" can replace just those. */
export type TrackRole = "narration" | "captions" | null;

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  role: TrackRole;
  muted: boolean;
  hidden: boolean;
  /** Audio gain for the whole track, 0–2. */
  volume: number;
}

export const TRANSITIONS = [
  { id: "none", label: "Cut" },
  { id: "fade", label: "Fade in" },
  { id: "crossfade", label: "Crossfade" },
  { id: "wipe", label: "Wipe" },
  { id: "slide", label: "Slide" },
] as const;
export type TransitionKind = (typeof TRANSITIONS)[number]["id"];

export const FILTERS = [
  { id: "none", label: "None", css: "none" },
  { id: "warm", label: "Warm", css: "sepia(0.22) saturate(1.18) hue-rotate(-6deg)" },
  { id: "cool", label: "Cool", css: "saturate(0.92) hue-rotate(10deg) brightness(1.03)" },
  { id: "vivid", label: "Vivid", css: "saturate(1.45) contrast(1.08)" },
  { id: "faded", label: "Faded film", css: "contrast(0.86) brightness(1.08) saturate(0.78)" },
  { id: "dark", label: "Moody", css: "brightness(0.82) contrast(1.15) saturate(0.9)" },
  { id: "mono", label: "Black & white", css: "grayscale(1) contrast(1.05)" },
  { id: "sepia", label: "Sepia", css: "sepia(0.85)" },
] as const;
export type FilterId = (typeof FILTERS)[number]["id"];

export const TEXT_STYLES = [
  { id: "caption", label: "Caption" },
  { id: "title", label: "Title" },
  { id: "lower-third", label: "Lower third" },
] as const;
export type TextStyle = (typeof TEXT_STYLES)[number]["id"];

export const TEXT_COLORS = ["#ffffff", "#ffd84d", "#ff8a3d", "#7fd1ff", "#9be38b", "#111111"] as const;

interface ClipBase {
  id: string;
  trackId: string;
  start: number;
  duration: number;
}

export interface VisualClip extends ClipBase {
  type: "visual";
  assetId: string;
  media: "video" | "image";
  /** Offset into the source video where this clip begins. */
  in: number;
  fit: "cover" | "contain";
  /** Pan & zoom over an image (ignored for video). */
  motion: ClipMotion | null;
  intensity: number;
  /** Part of the camera move this clip covers (0–1), so a split clip keeps one continuous move. */
  motionSpan: [number, number];
  filter: FilterId;
  opacity: number;
  transition: { kind: TransitionKind; duration: number };
  /** Picture fades out over this many seconds at the end. */
  fadeOut: number;
  /** Gain of the video's own sound, 0–2. */
  volume: number;
  /** Storyboard scene this clip was built from; marks chapter starts for SEO. */
  sceneId?: string | null;
}

export type AudioSourceRef = { kind: "asset"; id: string } | { kind: "take"; id: string };

export interface AudioClip extends ClipBase {
  type: "audio";
  source: AudioSourceRef;
  label: string;
  in: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
}

export interface TextClip extends ClipBase {
  type: "text";
  text: string;
  style: TextStyle;
  /** Size multiplier, 0.5–2. */
  size: number;
  color: string;
  /** Captions: highlight the word being spoken (timing estimated from text length). */
  highlight: boolean;
}

export type Clip = VisualClip | AudioClip | TextClip;

export interface TimelineDoc {
  version: 1;
  tracks: Track[];
  clips: Clip[];
  /** `narration.updatedAt` when the narration track was last built. */
  narrationSyncedAt: number | null;
  updatedAt: number;
}

export const MIN_CLIP = 0.1;
const round = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/* --------------------------------- Creation --------------------------------- */

export function newTrack(kind: TrackKind, name: string, role: TrackRole = null): Track {
  return { id: newId("trk"), kind, name, role, muted: false, hidden: false, volume: 1 };
}

export function emptyTimeline(): TimelineDoc {
  return {
    version: 1,
    tracks: [newTrack("text", "Captions", "captions"), newTrack("visual", "Video"), newTrack("audio", "Narration", "narration"), newTrack("audio", "Music")],
    clips: [],
    narrationSyncedAt: null,
    updatedAt: Date.now(),
  };
}

export function visualClip(p: Pick<VisualClip, "trackId" | "assetId" | "media" | "start" | "duration"> & Partial<VisualClip>): VisualClip {
  return {
    id: newId("clp"),
    type: "visual",
    in: 0,
    fit: "cover",
    motion: null,
    intensity: 0.12,
    motionSpan: [0, 1],
    filter: "none",
    opacity: 1,
    transition: { kind: "none", duration: 0.5 },
    fadeOut: 0,
    volume: 1,
    ...p,
  };
}

export function audioClip(p: Pick<AudioClip, "trackId" | "source" | "start" | "duration" | "label"> & Partial<AudioClip>): AudioClip {
  return { id: newId("clp"), type: "audio", in: 0, volume: 1, fadeIn: 0, fadeOut: 0, ...p };
}

export function textClip(p: Pick<TextClip, "trackId" | "start" | "duration" | "text"> & Partial<TextClip>): TextClip {
  return { id: newId("clp"), type: "text", style: "caption", size: 1, color: "#ffffff", highlight: false, ...p };
}

/* -------------------------------- Normalising -------------------------------- */

const num = (v: unknown, d: number, lo = -Infinity, hi = Infinity) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

function normalizeClip(raw: unknown, tracks: Map<string, Track>): Clip | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const track = tracks.get(str(c.trackId));
  if (!track) return null;
  const base = { id: str(c.id) || newId("clp"), trackId: track.id, start: num(c.start, 0, 0), duration: num(c.duration, 3, MIN_CLIP, 24 * 3600) };
  if (c.type === "visual" && track.kind === "visual" && typeof c.assetId === "string") {
    const t = (c.transition ?? {}) as Record<string, unknown>;
    return {
      ...base,
      type: "visual",
      assetId: c.assetId,
      media: c.media === "video" ? "video" : "image",
      in: num(c.in, 0, 0),
      fit: c.fit === "contain" ? "contain" : "cover",
      motion: MOTION_IDS.includes(c.motion as ClipMotion) ? (c.motion as ClipMotion) : null,
      intensity: num(c.intensity, 0.12, 0.05, 0.35),
      motionSpan: Array.isArray(c.motionSpan) && c.motionSpan.length === 2 ? [num(c.motionSpan[0], 0, 0, 1), num(c.motionSpan[1], 1, 0, 1)] : [0, 1],
      filter: oneOf(c.filter, FILTERS.map((f) => f.id), "none"),
      opacity: num(c.opacity, 1, 0, 1),
      transition: { kind: oneOf(t.kind, TRANSITIONS.map((x) => x.id), "none"), duration: num(t.duration, 0.5, 0.1, 3) },
      fadeOut: num(c.fadeOut, 0, 0, 5),
      volume: num(c.volume, 1, 0, 2),
      sceneId: typeof c.sceneId === "string" ? c.sceneId.slice(0, 40) : null,
    };
  }
  if (c.type === "audio" && track.kind === "audio") {
    const s = (c.source ?? {}) as Record<string, unknown>;
    if ((s.kind !== "asset" && s.kind !== "take") || typeof s.id !== "string") return null;
    return { ...base, type: "audio", source: { kind: s.kind, id: s.id }, label: str(c.label, "Audio"), in: num(c.in, 0, 0), volume: num(c.volume, 1, 0, 2), fadeIn: num(c.fadeIn, 0, 0, 10), fadeOut: num(c.fadeOut, 0, 0, 10) };
  }
  if (c.type === "text" && track.kind === "text") {
    return { ...base, type: "text", text: str(c.text).slice(0, 2000), style: oneOf(c.style, TEXT_STYLES.map((s) => s.id), "caption"), size: num(c.size, 1, 0.5, 2), color: /^#[0-9a-f]{6}$/i.test(str(c.color)) ? str(c.color) : "#ffffff", highlight: c.highlight === true };
  }
  return null;
}

export function normalizeTimeline(raw: unknown): TimelineDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1 || !Array.isArray(r.tracks)) return null;
  const tracks: Track[] = [];
  for (const t of r.tracks as Record<string, unknown>[]) {
    if (!t || typeof t !== "object") continue;
    const kind = oneOf(t.kind, ["visual", "audio", "text"] as const, "visual");
    tracks.push({ id: str(t.id) || newId("trk"), kind, name: str(t.name, "Track").slice(0, 60), role: t.role === "narration" || t.role === "captions" ? t.role : null, muted: t.muted === true, hidden: t.hidden === true, volume: num(t.volume, 1, 0, 2) });
  }
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const clips = Array.isArray(r.clips) ? (r.clips as unknown[]).map((c) => normalizeClip(c, byId)).filter((c): c is Clip => !!c) : [];
  return { version: 1, tracks, clips, narrationSyncedAt: typeof r.narrationSyncedAt === "number" ? r.narrationSyncedAt : null, updatedAt: num(r.updatedAt, Date.now()) };
}

/* ---------------------------------- Queries ---------------------------------- */

export const clipEnd = (c: Clip) => c.start + c.duration;

export function timelineDuration(doc: TimelineDoc): number {
  return doc.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

export function trackOf(doc: TimelineDoc, clip: Clip): Track | undefined {
  return doc.tracks.find((t) => t.id === clip.trackId);
}

/** The clip on the same track that ends where this one starts (for crossfades and slides). */
export function previousOnTrack(doc: TimelineDoc, clip: VisualClip): VisualClip | null {
  let best: VisualClip | null = null;
  for (const c of doc.clips) {
    if (c.id === clip.id || c.type !== "visual" || c.trackId !== clip.trackId) continue;
    if (Math.abs(clipEnd(c) - clip.start) < 0.05 || (c.start < clip.start && clipEnd(c) > clip.start)) {
      if (!best || c.start > best.start) best = c;
    }
  }
  return best;
}

/** Times a dragged edge may snap to: zero, the playhead and every clip edge. */
export function snapPoints(doc: TimelineDoc, exclude: Set<string>, playhead: number): number[] {
  const pts = [0, playhead];
  for (const c of doc.clips) if (!exclude.has(c.id)) pts.push(c.start, clipEnd(c));
  return pts;
}

export function snapTime(t: number, points: number[], threshold: number): number {
  let best = t;
  let dist = threshold;
  for (const p of points) {
    const d = Math.abs(p - t);
    if (d < dist) {
      dist = d;
      best = p;
    }
  }
  return best;
}

/* -------------------------------- Operations -------------------------------- */

function touch(doc: TimelineDoc, clips: Clip[], tracks = doc.tracks): TimelineDoc {
  return { ...doc, tracks, clips, updatedAt: Date.now() };
}

export function addClips(doc: TimelineDoc, clips: Clip[]): TimelineDoc {
  return touch(doc, [...doc.clips, ...clips]);
}

export function updateClip(doc: TimelineDoc, id: string, patch: Partial<Clip>): TimelineDoc {
  return touch(
    doc,
    doc.clips.map((c) => (c.id === id ? ({ ...c, ...patch, id: c.id, type: c.type } as Clip) : c)),
  );
}

export function removeClips(doc: TimelineDoc, ids: string[]): TimelineDoc {
  const set = new Set(ids);
  return touch(
    doc,
    doc.clips.filter((c) => !set.has(c.id)),
  );
}

/** Moves a clip in time and, if given, to another track of the same kind. */
export function moveClip(doc: TimelineDoc, id: string, start: number, trackId?: string): TimelineDoc {
  const clip = doc.clips.find((c) => c.id === id);
  if (!clip) return doc;
  const from = trackOf(doc, clip);
  const to = trackId ? doc.tracks.find((t) => t.id === trackId) : from;
  const target = to && from && to.kind === from.kind ? to.id : clip.trackId;
  return updateClip(doc, id, { start: round(Math.max(0, start)), trackId: target });
}

/**
 * Trims one edge to time `t`. `sourceLength` is the media's length in seconds
 * (null for images and text, which can be any length). A video clip may run
 * past its source; it then holds the last frame.
 */
export function trimClip(doc: TimelineDoc, id: string, edge: "start" | "end", t: number, sourceLength: number | null): TimelineDoc {
  const c = doc.clips.find((x) => x.id === id);
  if (!c) return doc;
  const end = clipEnd(c);
  if (edge === "end") {
    let next = Math.max(c.start + MIN_CLIP, t);
    if (c.type === "audio" && sourceLength !== null) next = Math.min(next, c.start + Math.max(MIN_CLIP, sourceLength - c.in));
    return updateClip(doc, id, { duration: round(next - c.start) });
  }
  let start = Math.min(end - MIN_CLIP, Math.max(0, t));
  if (c.type === "visual" || c.type === "audio") {
    const media = c.type === "audio" || (c.type === "visual" && c.media === "video");
    if (media) {
      // The in-point moves with the start edge and can't go below 0.
      start = Math.max(start, c.start - c.in);
      const inPoint = c.in + (start - c.start);
      if (sourceLength !== null) start = Math.min(start, c.start + Math.max(0, sourceLength - c.in - MIN_CLIP));
      return updateClip(doc, id, { start: round(start), duration: round(end - start), in: round(Math.max(0, inPoint)) } as Partial<Clip>);
    }
  }
  return updateClip(doc, id, { start: round(start), duration: round(end - start) });
}

/** Splits a clip at time t into two. Returns the new document and the right half's id. */
export function splitClip(doc: TimelineDoc, id: string, t: number): { doc: TimelineDoc; rightId: string | null } {
  const c = doc.clips.find((x) => x.id === id);
  if (!c || t <= c.start + MIN_CLIP || t >= clipEnd(c) - MIN_CLIP) return { doc, rightId: null };
  const leftDur = round(t - c.start);
  const right = { ...structuredClone(c), id: newId("clp"), start: round(t), duration: round(c.duration - leftDur) } as Clip;
  if (right.type === "visual") {
    right.in = round(right.in + leftDur);
    right.transition = { ...right.transition, kind: "none" };
  }
  let leftSpan: [number, number] | null = null;
  if (c.type === "visual" && right.type === "visual") {
    // The camera move continues across the cut instead of restarting.
    const [a, b] = c.motionSpan;
    const mid = a + (b - a) * (leftDur / c.duration);
    leftSpan = [a, round(mid)];
    right.motionSpan = [round(mid), b];
  }
  if (right.type === "audio") {
    right.in = round(right.in + leftDur);
    right.fadeIn = 0;
  }
  const left = { ...c, duration: leftDur } as Clip;
  if (left.type === "visual") {
    left.fadeOut = 0;
    if (leftSpan) left.motionSpan = leftSpan;
  }
  if (left.type === "audio") left.fadeOut = 0;
  return { doc: touch(doc, doc.clips.flatMap((x) => (x.id === id ? [left, right] : [x]))), rightId: right.id };
}

/** Copies clips to just after the last of them, on the same tracks. */
export function duplicateClips(doc: TimelineDoc, ids: string[]): { doc: TimelineDoc; newIds: string[] } {
  const src = doc.clips.filter((c) => ids.includes(c.id));
  if (!src.length) return { doc, newIds: [] };
  const first = Math.min(...src.map((c) => c.start));
  const last = Math.max(...src.map(clipEnd));
  const copies = src.map((c) => ({ ...structuredClone(c), id: newId("clp"), start: round(last + (c.start - first)) }) as Clip);
  return { doc: addClips(doc, copies), newIds: copies.map((c) => c.id) };
}

export function addTrack(doc: TimelineDoc, kind: TrackKind): TimelineDoc {
  const n = doc.tracks.filter((t) => t.kind === kind).length + 1;
  const name = kind === "visual" ? `Video ${n}` : kind === "audio" ? `Audio ${n}` : `Text ${n}`;
  const track = newTrack(kind, name);
  // New visual tracks go above existing ones (drawn on top); others go at the end of their group.
  const idx = kind === "visual" ? doc.tracks.findIndex((t) => t.kind === "visual") : doc.tracks.map((t) => t.kind).lastIndexOf(kind) + 1;
  const tracks = [...doc.tracks];
  tracks.splice(idx < 0 ? tracks.length : idx, 0, track);
  return touch(doc, doc.clips, tracks);
}

export function updateTrack(doc: TimelineDoc, id: string, patch: Partial<Omit<Track, "id" | "kind">>): TimelineDoc {
  return touch(
    doc,
    doc.clips,
    doc.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
  );
}

export function removeTrack(doc: TimelineDoc, id: string): TimelineDoc {
  return touch(
    doc,
    doc.clips.filter((c) => c.trackId !== id),
    doc.tracks.filter((t) => t.id !== id),
  );
}

export function moveTrack(doc: TimelineDoc, id: string, dir: -1 | 1): TimelineDoc {
  const i = doc.tracks.findIndex((t) => t.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= doc.tracks.length) return doc;
  const tracks = [...doc.tracks];
  [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
  return touch(doc, doc.clips, tracks);
}

/** Every asset id and take id the timeline uses. */
export function mediaRefs(doc: TimelineDoc): { assets: Set<string>; takes: Set<string> } {
  const assets = new Set<string>();
  const takes = new Set<string>();
  for (const c of doc.clips) {
    if (c.type === "visual") assets.add(c.assetId);
    if (c.type === "audio") (c.source.kind === "asset" ? assets : takes).add(c.source.id);
  }
  return { assets, takes };
}

/** Rewrites take ids (used when a project is duplicated and its takes copied). */
export function remapTakes(doc: TimelineDoc, map: Map<string, string>): TimelineDoc {
  return {
    ...doc,
    clips: doc.clips.map((c) => (c.type === "audio" && c.source.kind === "take" && map.has(c.source.id) ? { ...c, source: { kind: "take", id: map.get(c.source.id)! } } : c)),
  };
}
