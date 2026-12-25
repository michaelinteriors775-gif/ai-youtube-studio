/**
 * Audio mixing with Web Audio. The same scheduling code drives the live
 * preview (AudioContext) and the export (OfflineAudioContext, in chunks).
 */

import { type AudioClip, type TimelineDoc, type VisualClip } from "./model";

export const MIX_RATE = 48_000;

/** Cache key for a clip's audio. */
export function audioKey(c: AudioClip | VisualClip): string {
  return c.type === "visual" ? `asset:${c.assetId}` : `${c.source.kind}:${c.source.id}`;
}

export interface MixSource {
  key: string;
  start: number;
  duration: number;
  in: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
}

/** Everything that makes sound: audio clips, plus the sound of video clips. */
export function mixSources(doc: TimelineDoc): MixSource[] {
  const out: MixSource[] = [];
  for (const c of doc.clips) {
    const track = doc.tracks.find((t) => t.id === c.trackId);
    if (!track || track.muted) continue;
    if (c.type === "audio" && c.volume > 0) out.push({ key: audioKey(c), start: c.start, duration: c.duration, in: c.in, gain: c.volume * track.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut });
    if (c.type === "visual" && c.media === "video" && c.volume > 0 && !track.hidden) out.push({ key: audioKey(c), start: c.start, duration: c.duration, in: c.in, gain: c.volume * track.volume, fadeIn: 0, fadeOut: c.fadeOut });
  }
  return out;
}

const EDGE = 0.005; // short ramps at clip edges stop clicks

function envelope(s: MixSource, t: number): number {
  const end = s.start + s.duration;
  const fi = Math.max(EDGE, s.fadeIn);
  const fo = Math.max(EDGE, s.fadeOut);
  return s.gain * Math.max(0, Math.min(1, (t - s.start) / fi, (end - t) / fo));
}

/**
 * Schedules the timeline range [from, to) on `ctx`, starting at context time
 * `when`. Returns the nodes so the preview can stop them.
 */
export function scheduleMix(ctx: BaseAudioContext, sources: MixSource[], buffers: Map<string, AudioBuffer | null>, from: number, to: number, when: number): AudioBufferSourceNode[] {
  const nodes: AudioBufferSourceNode[] = [];
  for (const s of sources) {
    const buffer = buffers.get(s.key);
    if (!buffer) continue;
    const end = s.start + s.duration;
    const segStart = Math.max(from, s.start);
    const segEnd = Math.min(to, end);
    if (segEnd <= segStart) continue;
    const offset = s.in + (segStart - s.start);
    if (offset >= buffer.duration) continue;
    const length = Math.min(segEnd - segStart, buffer.duration - offset);
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    const gain = ctx.createGain();
    const at = (t: number) => when + (t - from);
    const points = [segStart, s.start + Math.max(EDGE, s.fadeIn), end - Math.max(EDGE, s.fadeOut), segStart + length].filter((p) => p >= segStart && p <= segStart + length).sort((a, b) => a - b);
    gain.gain.setValueAtTime(envelope(s, segStart), at(segStart));
    for (const p of points.slice(1)) gain.gain.linearRampToValueAtTime(envelope(s, p), at(p));
    node.connect(gain).connect(ctx.destination);
    node.start(Math.max(when, at(segStart)), offset, length);
    nodes.push(node);
  }
  return nodes;
}

/** Renders [from, to) of the mix to a stereo AudioBuffer (export). */
export async function renderMixChunk(sources: MixSource[], buffers: Map<string, AudioBuffer | null>, from: number, to: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.round((to - from) * MIX_RATE)), MIX_RATE);
  scheduleMix(ctx, sources, buffers, from, to, 0);
  return ctx.startRendering();
}

export const hasSound = (doc: TimelineDoc) => mixSources(doc).length > 0;
