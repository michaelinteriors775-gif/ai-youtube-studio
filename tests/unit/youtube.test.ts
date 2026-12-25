import { describe, expect, it } from "vitest";
import { emptyTimeline, textClip } from "@/lib/editor/model";
import { captionsSrt } from "@/lib/youtube/captions";
import { isoDurationSeconds, metaProblems, parseMeta } from "@/lib/youtube/model";
import { defaultPublishSettings, forkYouTube, normalizeYouTube } from "@/lib/youtube/project";
import { seal, unseal } from "@/server/youtube/seal";

const NOW = Date.parse("2026-12-21T12:00:00Z");
const base = { title: "A title", description: "", tags: [], categoryId: "22", defaultLanguage: "en", defaultAudioLanguage: "en", privacy: "private" as const, publishAt: null, madeForKids: false, syntheticMedia: false, license: "youtube" as const, embeddable: true, publicStats: true };

describe("video metadata", () => {
  it("accepts valid metadata", () => {
    expect(metaProblems(base, NOW)).toEqual([]);
  });

  it("requires a future, private schedule", () => {
    expect(metaProblems({ ...base, publishAt: "2026-12-21T11:00:00Z" }, NOW)).toContain("Pick a publish time in the future.");
    expect(metaProblems({ ...base, privacy: "public", publishAt: "2026-12-22T11:00:00Z" }, NOW)).toContain("Scheduled videos must be uploaded as private.");
    expect(metaProblems({ ...base, publishAt: "soon" }, NOW)).toContain("The scheduled time isn't valid.");
  });

  it("rejects angle brackets and a missing category", () => {
    const p = metaProblems({ ...base, title: "<b>", description: "a > b", categoryId: "" }, NOW);
    expect(p).toHaveLength(3);
  });

  it("requires the made-for-kids answer when parsing untrusted input", () => {
    expect(parseMeta({ ...base, madeForKids: undefined })).toMatchObject({ ok: false, message: expect.stringMatching(/made for kids/) });
    expect(parseMeta({ ...base, privacy: "secret" })).toMatchObject({ ok: false });
    expect(parseMeta({ ...base, tags: [" a ", 3, ""] })).toMatchObject({ ok: true, meta: { tags: ["a"] } });
  });

  it("parses ISO 8601 durations", () => {
    expect(isoDurationSeconds("PT1H2M3S")).toBe(3723);
    expect(isoDurationSeconds("P1DT1S")).toBe(86401);
    expect(isoDurationSeconds("12:00")).toBeNull();
  });
});

describe("captions", () => {
  it("writes SRT from visible caption tracks only, in time order", () => {
    const d = emptyTimeline();
    const captions = d.tracks[0];
    const hidden = { ...captions, id: "hidden", hidden: true };
    d.tracks.push(hidden);
    d.clips.push(textClip({ trackId: captions.id, start: 61.5, duration: 2, text: "Second" }));
    d.clips.push(textClip({ trackId: captions.id, start: 0.25, duration: 1.2, text: " First " }));
    d.clips.push(textClip({ trackId: hidden.id, start: 5, duration: 1, text: "Hidden" }));
    d.clips.push(textClip({ trackId: captions.id, start: 9, duration: 1, text: "   " }));
    const { srt, count } = captionsSrt(d);
    expect(count).toBe(2);
    expect(srt).toBe("1\n00:00:00,250 --> 00:00:01,450\nFirst\n\n2\n00:01:01,500 --> 00:01:03,500\nSecond\n");
  });
});

describe("publish link", () => {
  it("keeps settings but not the uploaded video when a project is copied", () => {
    const link = { ...normalizeYouTube({ settings: { ...defaultPublishSettings(), madeForKids: false } })!, videoId: "abc", channelId: "UC1" };
    const copy = forkYouTube(link)!;
    expect(copy.videoId).toBeNull();
    expect(copy.settings.madeForKids).toBe(false);
  });

  it("drops a broken pending upload", () => {
    expect(normalizeYouTube({ pending: { handle: 5 } })?.pending).toBeNull();
  });
});

describe("sealed values", () => {
  const secret = "a".repeat(40);

  it("round-trips and is bound to its purpose and secret", () => {
    const token = seal({ r: "refresh" }, secret, "tokens");
    expect(unseal(token, secret, "tokens")).toEqual({ r: "refresh" });
    expect(unseal(token, secret, "upload")).toBeNull();
    expect(unseal(token, "b".repeat(40), "tokens")).toBeNull();
  });

  it("rejects tampered or junk tokens", () => {
    const token = seal({ x: 1 }, secret, "tokens");
    const flipped = token.slice(0, -2) + (token.at(-2) === "A" ? "B" : "A") + token.at(-1);
    expect(unseal(flipped, secret, "tokens")).toBeNull();
    expect(unseal("short", secret, "tokens")).toBeNull();
    expect(unseal(null, secret, "tokens")).toBeNull();
  });
});
