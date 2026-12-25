/** Putting library audio on the editor timeline (Music & Sound → Video Editor). */

import { addClips, audioClip, newTrack, timelineDuration, type TimelineDoc, type Track } from "@/lib/editor/model";
import type { Asset } from "@/lib/types";

export type SoundRole = "music" | "sfx";

const TRACK_NAME: Record<SoundRole, string> = { music: "Music", sfx: "Sound effects" };

/**
 * Adds the asset as an audio clip at `at` seconds on a free Music or
 * Sound effects track, creating that track when every candidate is busy.
 * Music is trimmed to the end of the edit and faded; it sits low under narration.
 */
export function placeSound(doc: TimelineDoc, asset: Asset, role: SoundRole, at: number): { doc: TimelineDoc; clipId: string; trackName: string } {
  const length = asset.duration ?? 0;
  if (!(length > 0)) throw new Error("This audio has no known length; open it in the Asset Library to check that it plays.");
  const end = timelineDuration(doc);
  const start = Math.max(0, Math.round(at * 1000) / 1000);
  const duration = role === "music" && end > start + 1 ? Math.min(length, end - start) : length;

  const free = (t: Track) => !doc.clips.some((c) => c.trackId === t.id && c.start < start + duration - 0.001 && c.start + c.duration > start + 0.001);
  const candidates = doc.tracks.filter((t) => t.kind === "audio" && t.role === null);
  const preferred = [...candidates.filter((t) => t.name.toLowerCase().startsWith(TRACK_NAME[role].toLowerCase())), ...candidates.filter((t) => !t.name.toLowerCase().startsWith(TRACK_NAME[role].toLowerCase()) && t.name.toLowerCase().startsWith("audio"))];
  let next = doc;
  let track = preferred.find(free);
  if (!track) {
    const n = candidates.filter((t) => t.name.toLowerCase().startsWith(TRACK_NAME[role].toLowerCase())).length;
    track = newTrack("audio", n ? `${TRACK_NAME[role]} ${n + 1}` : TRACK_NAME[role]);
    const idx = doc.tracks.map((t) => t.kind).lastIndexOf("audio") + 1;
    const tracks = [...doc.tracks];
    tracks.splice(idx || tracks.length, 0, track);
    next = { ...doc, tracks };
  }

  const clip = audioClip({
    trackId: track.id,
    source: { kind: "asset", id: asset.id },
    label: asset.name,
    start,
    duration,
    volume: role === "music" ? 0.3 : 0.8,
    fadeIn: role === "music" ? Math.min(1, duration / 4) : 0,
    fadeOut: role === "music" ? Math.min(3, duration / 4) : 0,
  });
  return { doc: addClips(next, [clip]), clipId: clip.id, trackName: track.name };
}
