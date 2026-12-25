import { describe, expect, it } from "vitest";
import {
  addTrack,
  audioClip,
  duplicateClips,
  emptyTimeline,
  mediaRefs,
  MIN_CLIP,
  moveClip,
  normalizeTimeline,
  previousOnTrack,
  removeTrack,
  snapTime,
  splitClip,
  textClip,
  timelineDuration,
  trimClip,
  visualClip,
  type TimelineDoc,
  type VisualClip,
} from "@/lib/editor/model";

function doc() {
  const d = emptyTimeline();
  const [captions, video, narration] = d.tracks;
  return { d, captions, video, narration };
}

describe("timeline model", () => {
  it("measures the timeline by its last clip end", () => {
    const { d, video } = doc();
    d.clips.push(visualClip({ trackId: video.id, assetId: "a", media: "image", start: 2, duration: 3 }));
    d.clips.push(visualClip({ trackId: video.id, assetId: "b", media: "image", start: 0, duration: 1 }));
    expect(timelineDuration(d)).toBe(5);
  });

  it("splits a video clip, moving the in-point and continuing the camera move", () => {
    const { d, video } = doc();
    const c = visualClip({ trackId: video.id, assetId: "v", media: "video", start: 1, duration: 4, in: 2, motionSpan: [0, 1], fadeOut: 1, transition: { kind: "fade", duration: 0.5 } });
    d.clips.push(c);
    const { doc: out, rightId } = splitClip(d, c.id, 2);
    const left = out.clips.find((x) => x.id === c.id) as VisualClip;
    const right = out.clips.find((x) => x.id === rightId) as VisualClip;
    expect(left.duration).toBe(1);
    expect(left.fadeOut).toBe(0);
    expect(left.motionSpan).toEqual([0, 0.25]);
    expect(right.start).toBe(2);
    expect(right.duration).toBe(3);
    expect(right.in).toBe(3);
    expect(right.motionSpan).toEqual([0.25, 1]);
    expect(right.transition.kind).toBe("none");
    expect(right.fadeOut).toBe(1);
  });

  it("refuses to split too close to an edge", () => {
    const { d, video } = doc();
    const c = visualClip({ trackId: video.id, assetId: "v", media: "image", start: 0, duration: 2 });
    d.clips.push(c);
    expect(splitClip(d, c.id, MIN_CLIP / 2).rightId).toBeNull();
    expect(splitClip(d, c.id, 2).rightId).toBeNull();
  });

  it("trims a video's start without letting the in-point go below zero", () => {
    const { d, video } = doc();
    const c = visualClip({ trackId: video.id, assetId: "v", media: "video", start: 5, duration: 4, in: 1 });
    d.clips.push(c);
    const out = trimClip(d, c.id, "start", 0, 20).clips[0] as VisualClip;
    expect(out.start).toBe(4);
    expect(out.in).toBe(0);
    expect(out.duration).toBe(5);
  });

  it("limits an audio clip's end to the length of its source", () => {
    const { d, narration } = doc();
    const c = audioClip({ trackId: narration.id, source: { kind: "take", id: "t1" }, start: 0, duration: 2, label: "x", in: 1 });
    d.clips.push(c);
    expect(trimClip(d, c.id, "end", 30, 5).clips[0].duration).toBe(4);
  });

  it("only moves clips to a track of the same kind, and never before zero", () => {
    const { d, video, narration } = doc();
    const c = visualClip({ trackId: video.id, assetId: "v", media: "image", start: 3, duration: 1 });
    d.clips.push(c);
    const moved = moveClip(d, c.id, -2, narration.id).clips[0];
    expect(moved.start).toBe(0);
    expect(moved.trackId).toBe(video.id);
  });

  it("snaps only within the threshold", () => {
    expect(snapTime(4.96, [0, 5, 10], 0.1)).toBe(5);
    expect(snapTime(4.5, [0, 5, 10], 0.1)).toBe(4.5);
  });

  it("finds the clip a transition blends from", () => {
    const { d, video } = doc();
    const a = visualClip({ trackId: video.id, assetId: "a", media: "image", start: 0, duration: 3 });
    const b = visualClip({ trackId: video.id, assetId: "b", media: "image", start: 3, duration: 3 });
    d.clips.push(a, b);
    expect(previousOnTrack(d, b)?.id).toBe(a.id);
    expect(previousOnTrack(d, a)).toBeNull();
  });

  it("duplicates clips after the last selected one", () => {
    const { d, video } = doc();
    const a = visualClip({ trackId: video.id, assetId: "a", media: "image", start: 1, duration: 2 });
    d.clips.push(a);
    const { doc: out, newIds } = duplicateClips(d, [a.id]);
    expect(out.clips.find((c) => c.id === newIds[0])?.start).toBe(3);
  });

  it("puts a new visual track above the existing ones and drops a removed track's clips", () => {
    const { d, video } = doc();
    d.clips.push(visualClip({ trackId: video.id, assetId: "a", media: "image", start: 0, duration: 1 }));
    const added = addTrack(d, "visual");
    expect(added.tracks[1].name).toBe("Video 2");
    expect(removeTrack(added, video.id).clips).toHaveLength(0);
  });

  it("collects asset and take references", () => {
    const { d, video, narration } = doc();
    d.clips.push(visualClip({ trackId: video.id, assetId: "img", media: "image", start: 0, duration: 1 }));
    d.clips.push(audioClip({ trackId: narration.id, source: { kind: "take", id: "tk" }, start: 0, duration: 1, label: "n" }));
    const refs = mediaRefs(d);
    expect([...refs.assets]).toEqual(["img"]);
    expect([...refs.takes]).toEqual(["tk"]);
  });
});

describe("normalizeTimeline", () => {
  it("rejects documents that aren't timelines", () => {
    expect(normalizeTimeline(null)).toBeNull();
    expect(normalizeTimeline({ version: 2, tracks: [] })).toBeNull();
  });

  it("clamps values and drops clips on missing or mismatched tracks", () => {
    const raw = {
      version: 1,
      tracks: [
        { id: "v", kind: "visual", name: "V" },
        { id: "t", kind: "text", name: "T", role: "captions" },
      ],
      clips: [
        { id: "c1", type: "visual", trackId: "v", assetId: "a", start: -5, duration: 0, opacity: 9, filter: "nope", intensity: 3 },
        { id: "c2", type: "text", trackId: "t", text: "hi", color: "red", size: 10 },
        { id: "c3", type: "text", trackId: "v", text: "wrong track kind" },
        { id: "c4", type: "visual", trackId: "missing", assetId: "a" },
      ],
    };
    const doc = normalizeTimeline(raw) as TimelineDoc;
    expect(doc.clips.map((c) => c.id)).toEqual(["c1", "c2"]);
    const v = doc.clips[0] as VisualClip;
    expect(v.start).toBe(0);
    expect(v.duration).toBe(MIN_CLIP);
    expect(v.opacity).toBe(1);
    expect(v.filter).toBe("none");
    expect(v.intensity).toBe(0.35);
    const t = doc.clips[1];
    expect(t.type === "text" && t.color).toBe("#ffffff");
    expect(t.type === "text" && t.size).toBe(2);
  });

  it("keeps a valid document unchanged", () => {
    const { d, captions } = doc();
    d.clips.push(textClip({ trackId: captions.id, start: 1, duration: 2, text: "Hello" }));
    expect(normalizeTimeline(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });
});
