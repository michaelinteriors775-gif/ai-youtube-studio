/**
 * Builds a first cut from the project: each storyboard scene's clip or image
 * on the video track, the Voice Studio narration on the narration track, and
 * captions from the narration text. Everything it makes is ordinary, editable
 * timeline clips.
 */

import { normalizeStoryboard } from "@/lib/docs";
import type { Asset, NarrationDoc, Project, Scene } from "@/lib/types";
import { suggestClip } from "@/lib/video/recommend";
import { PAUSES } from "@/lib/voice/narration";
import { audioClip, newTrack, textClip, visualClip, type Clip, type TimelineDoc, type TrackKind, type TransitionKind } from "./model";

export interface AssembleOptions {
  transition: TransitionKind;
  captions: boolean;
  /** Pan & zoom on scenes that only have an image. */
  motion: boolean;
}

export interface AssembleReport {
  scenes: number;
  withClip: number;
  withImage: number;
  /** Scene numbers (1-based) with neither, which become gaps. */
  missingVisual: number[];
  narrated: number;
  /** Narration sentences with no audio yet; they are left out. */
  missingTakes: number;
  seconds: number;
}

/** Narration takes placed one after another with the Voice Studio pauses. */
export function narrationPlacement(narration: NarrationDoc | null) {
  const placed: { segmentId: string; sceneId: string | null; takeId: string; text: string; start: number; duration: number }[] = [];
  let missing = 0;
  if (!narration) return { placed, missing, end: 0 };
  let t = 0;
  const pauses = PAUSES[narration.pause];
  const withTake = narration.segments.filter((s) => s.take);
  missing = narration.segments.length - withTake.length;
  withTake.forEach((s, i) => {
    placed.push({ segmentId: s.id, sceneId: s.sceneId, takeId: s.take!.id, text: s.text, start: t, duration: s.take!.duration });
    t += s.take!.duration + (i === withTake.length - 1 ? 0 : pauses[s.breakAfter]);
  });
  return { placed, missing, end: t };
}

/** Caption chunks of at most ~84 characters, timed in proportion to their length. */
export function captionChunks(text: string, start: number, duration: number): { text: string; start: number; duration: number }[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return [];
  const chunks: string[] = [];
  let cur = "";
  for (const w of words) {
    if (cur && cur.length + 1 + w.length > 84) {
      chunks.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) chunks.push(cur);
  const total = chunks.reduce((n, c) => n + c.length, 0);
  let t = start;
  return chunks.map((c) => {
    const d = (duration * c.length) / total;
    const out = { text: c, start: t, duration: d };
    t += d;
    return out;
  });
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function narrationAndCaptions(project: Project, tracks: { narration: string; captions: string }, captions: boolean) {
  const { placed, missing, end } = narrationPlacement(project.narration);
  const clips: Clip[] = [];
  for (const p of placed) {
    clips.push(audioClip({ trackId: tracks.narration, source: { kind: "take", id: p.takeId }, start: r3(p.start), duration: r3(p.duration), label: p.text.slice(0, 60) }));
    if (captions) {
      for (const c of captionChunks(p.text, p.start, p.duration)) {
        clips.push(textClip({ trackId: tracks.captions, text: c.text, start: r3(c.start), duration: r3(Math.max(0.2, c.duration)), style: "caption", highlight: true }));
      }
    }
  }
  return { clips, placed, missing, end };
}

export function assembleTimeline(project: Project, assets: Asset[], opts: AssembleOptions): { doc: TimelineDoc; report: AssembleReport } {
  const board = normalizeStoryboard(project.storyboard);
  const byId = new Map(assets.map((a) => [a.id, a]));
  const captionsTrack = newTrack("text", "Captions", "captions");
  const video = newTrack("visual", "Video");
  const narrationTrack = newTrack("audio", "Narration", "narration");
  const music = newTrack("audio", "Music");
  const nar = narrationAndCaptions(project, { narration: narrationTrack.id, captions: captionsTrack.id }, opts.captions);

  // Scene lengths: from the scene's own narration when every sentence is tied
  // to scenes, otherwise the storyboard's estimates scaled to the narration.
  const scenes = board.scenes;
  const lengths = new Map<string, number>();
  const sceneTied = nar.placed.length > 0 && nar.placed.every((p) => p.sceneId);
  if (sceneTied) {
    for (let i = 0; i < scenes.length; i++) {
      const own = nar.placed.filter((p) => p.sceneId === scenes[i].id);
      if (!own.length) continue;
      const nextStart = nar.placed.find((p) => scenes.findIndex((s) => s.id === p.sceneId) > i)?.start;
      const last = own[own.length - 1];
      lengths.set(scenes[i].id, (nextStart ?? last.start + last.duration) - own[0].start);
    }
  }
  const estimate = scenes.reduce((n, s) => n + s.durationSec, 0);
  const scale = !sceneTied && nar.end > 0 && estimate > 0 ? nar.end / estimate : 1;

  const clips: Clip[] = [...nar.clips];
  const report: AssembleReport = { scenes: scenes.length, withClip: 0, withImage: 0, missingVisual: [], narrated: nar.placed.length, missingTakes: nar.missing, seconds: 0 };
  let t = 0;
  scenes.forEach((scene: Scene, i) => {
    const len = Math.max(1, lengths.get(scene.id) ?? scene.durationSec * scale);
    const transition = { kind: i === 0 ? (opts.transition === "none" ? "none" : "fade") : opts.transition, duration: 0.5 } as const;
    const vid = scene.videoAssetId ? byId.get(scene.videoAssetId) : undefined;
    const img = scene.imageAssetId ? byId.get(scene.imageAssetId) : undefined;
    if (vid && vid.kind === "video") {
      clips.push(visualClip({ trackId: video.id, assetId: vid.id, media: "video", start: r3(t), duration: r3(len), transition, sceneId: scene.id }));
      report.withClip++;
    } else if (img && img.kind === "image") {
      clips.push(visualClip({ trackId: video.id, assetId: img.id, media: "image", start: r3(t), duration: r3(len), transition, sceneId: scene.id, motion: opts.motion ? suggestClip(scene).move : null }));
      report.withImage++;
    } else report.missingVisual.push(i + 1);
    t += len;
  });
  // Last picture fades out at the very end.
  const lastVisual = [...clips].reverse().find((c) => c.type === "visual");
  if (lastVisual && lastVisual.type === "visual") lastVisual.fadeOut = 0.8;
  report.seconds = Math.max(t, nar.end);

  const doc: TimelineDoc = {
    version: 1,
    tracks: [captionsTrack, video, narrationTrack, music],
    clips,
    narrationSyncedAt: project.narration?.updatedAt ?? null,
    updatedAt: Date.now(),
  };
  return { doc, report };
}

/** Replaces only the narration and caption tracks' clips with the current Voice Studio narration. */
export function resyncNarration(doc: TimelineDoc, project: Project, captions: boolean): { doc: TimelineDoc; placed: number; missing: number } {
  const ensure = (role: "narration" | "captions", kind: TrackKind, name: string) => doc.tracks.find((t) => t.role === role) ?? newTrack(kind, name, role);
  const narrationTrack = ensure("narration", "audio", "Narration");
  const captionsTrack = ensure("captions", "text", "Captions");
  const tracks = [...doc.tracks];
  if (!tracks.includes(captionsTrack)) tracks.unshift(captionsTrack);
  if (!tracks.includes(narrationTrack)) tracks.push(narrationTrack);
  const nar = narrationAndCaptions(project, { narration: narrationTrack.id, captions: captionsTrack.id }, captions);
  const keep = doc.clips.filter((c) => c.trackId !== narrationTrack.id && !(captions && c.trackId === captionsTrack.id));
  return {
    doc: { ...doc, tracks, clips: [...keep, ...nar.clips], narrationSyncedAt: project.narration?.updatedAt ?? null, updatedAt: Date.now() },
    placed: nar.placed.length,
    missing: nar.missing,
  };
}
