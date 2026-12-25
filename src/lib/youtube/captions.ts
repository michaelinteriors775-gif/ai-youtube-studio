import type { TimelineDoc } from "@/lib/editor/model";

const stamp = (sec: number) => {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
};

/** Caption clips (the edit's captions track) as SubRip text. Muted or hidden tracks are left out. */
export function captionsSrt(doc: TimelineDoc | null): { srt: string; count: number } {
  if (!doc) return { srt: "", count: 0 };
  const tracks = new Set(doc.tracks.filter((t) => t.role === "captions" && !t.hidden).map((t) => t.id));
  const clips = doc.clips
    .filter((c) => c.type === "text" && tracks.has(c.trackId) && c.text.trim())
    .sort((a, b) => a.start - b.start) as Extract<TimelineDoc["clips"][number], { type: "text" }>[];
  const srt = clips.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.start + c.duration)}\n${c.text.trim()}\n`).join("\n");
  return { srt, count: clips.length };
}
