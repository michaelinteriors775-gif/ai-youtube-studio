import { describe, expect, it } from "vitest";
import { emptyTimeline, visualClip } from "@/lib/editor/model";
import { buildDescription, containsPhrase, creditLine, emptySeo, normalizeHashtag, planChapters, stripChapters, tagsLength, timestamp, titleChecks } from "@/lib/seo/model";
import type { Asset, Project } from "@/lib/types";

const project = (durations: number[]) =>
  ({ storyboard: { scenes: durations.map((d, i) => ({ id: `s${i}`, title: `Scene ${i + 1}`, durationSec: d })) } }) as unknown as Project;

describe("SEO checks", () => {
  it("matches whole phrases only", () => {
    expect(containsPhrase("The lost cities of Cappadocia", "lost cities")).toBe(true);
    expect(containsPhrase("The lostcities", "lost cities")).toBe(false);
  });

  it("flags titles over YouTube's limit and angle brackets", () => {
    const levels = titleChecks("x".repeat(101) + "<", "").map((c) => c.level);
    expect(levels.filter((l) => l === "error")).toHaveLength(2);
    expect(titleChecks("", "")[0].level).toBe("error");
  });

  it("counts tag length the way YouTube does", () => {
    // "a" (1) + "," + "b c" with quotes (5) = 7
    expect(tagsLength(["a", "b c"])).toBe(7);
    expect(tagsLength([])).toBe(0);
  });

  it("normalises hashtags", () => {
    expect(normalizeHashtag("  ##Ancient History ")).toBe("#AncientHistory");
    expect(normalizeHashtag("#")).toBe("");
  });

  it("removes existing chapter lists from a summary", () => {
    expect(stripChapters("Intro text\n\nChapters:\n0:00 Start\n1:20 Middle\n\nOutro")).toBe("Intro text\n\nOutro");
  });

  it("formats timestamps", () => {
    expect(timestamp(65, false)).toBe("01:05");
    expect(timestamp(3725, false)).toBe("1:02:05");
    expect(timestamp(5, true)).toBe("0:00:05");
  });
});

describe("chapters", () => {
  it("estimates from storyboard durations and merges chapters under 10 seconds", () => {
    const plan = planChapters(project([30, 5, 30, 30]), null, {});
    expect(plan.source).toBe("estimate");
    expect(plan.chapters.map((c) => c.start)).toEqual([0, 35, 65]);
    expect(plan.merged).toBe(1);
    expect(plan.problems).toEqual([]);
  });

  it("uses real scene start times from the edit and adds an intro", () => {
    const tl = emptyTimeline();
    const video = tl.tracks[1];
    tl.clips.push(visualClip({ trackId: video.id, assetId: "a", media: "image", start: 12, duration: 20, sceneId: "s0" }));
    tl.clips.push(visualClip({ trackId: video.id, assetId: "b", media: "image", start: 32, duration: 20, sceneId: "s1" }));
    const plan = planChapters(project([10, 10]), tl, { intro: "Welcome" });
    expect(plan.source).toBe("edit");
    expect(plan.chapters).toEqual([
      { key: "intro", start: 0, name: "Welcome" },
      { key: "s0", start: 12, name: "Scene 1" },
      { key: "s1", start: 32, name: "Scene 2" },
    ]);
  });

  it("explains when there are too few chapters", () => {
    expect(planChapters(project([60]), null, {}).problems[0]).toMatch(/at least three chapters/);
  });
});

describe("description and credits", () => {
  const asset = (license: Asset["license"]) => ({ id: "a", name: "Song", license }) as Asset;

  it("builds credit lines only where the licence asks for one", () => {
    expect(creditLine(asset({ kind: "cc-by", author: "Ann", source: "freemusic.example", attribution: "", notes: "" }))).toBe("“Song” by Ann CC BY (freemusic.example)");
    expect(creditLine(asset({ kind: "cc0", author: "", source: "", attribution: "", notes: "" }))).toBeNull();
    expect(creditLine(asset({ kind: "own", author: "", source: "", attribution: "Thanks to Bo", notes: "" }))).toBe("Thanks to Bo");
  });

  it("assembles summary, chapters, credits and hashtags", () => {
    const seo = { ...emptySeo(), summary: "About it.", hashtags: ["#a", "#b"], includeChapters: true, includeCredits: true };
    const plan = planChapters(project([20, 20, 20]), null, {});
    expect(buildDescription(seo, plan, ["Credit 1"])).toBe("About it.\n\nChapters\n00:00 Scene 1\n00:20 Scene 2\n00:40 Scene 3\n\nCredits\nCredit 1\n\n#a #b");
  });
});
