import { describe, expect, it } from "vitest";
import { normalizeProject } from "@/lib/projectModel";

const NOW = 1_800_000_000_000;

describe("normalizeProject", () => {
  it("fills in everything a minimal stored record is missing", () => {
    const p = normalizeProject({ id: "prj_1", name: "Old project" }, { mode: "stored", now: NOW })!;
    expect(p).toMatchObject({
      id: "prj_1",
      schemaVersion: 1,
      name: "Old project",
      format: "long-form",
      status: "idea",
      targetDate: null,
      exportSettings: { resolution: "1080p", fps: 30, aspect: "16:9" },
      script: null,
      timeline: null,
      youtube: null,
    });
  });

  it("drops invalid values", () => {
    const p = normalizeProject(
      { id: "prj_1", name: "  ", status: "hacked", format: "nope", targetDate: "next week", exportSettings: { fps: 1000, resolution: "8k", aspect: "2:1" }, timeline: { version: 9 }, createdAt: -5 },
      { mode: "stored", now: NOW },
    )!;
    expect(p.name).toBe("Untitled project");
    expect(p.status).toBe("idea");
    expect(p.format).toBe("long-form");
    expect(p.targetDate).toBeNull();
    expect(p.exportSettings).toEqual({ resolution: "1080p", fps: 30, aspect: "16:9" });
    expect(p.timeline).toBeNull();
    expect(p.createdAt).toBe(NOW);
  });

  it("uses the format's aspect ratio by default", () => {
    expect(normalizeProject({ id: "p", name: "S", format: "short" }, { mode: "stored" })!.exportSettings.aspect).toBe("9:16");
  });

  it("rejects things that aren't projects", () => {
    expect(normalizeProject(null, { mode: "stored" })).toBeNull();
    expect(normalizeProject([], { mode: "stored" })).toBeNull();
    expect(normalizeProject({ name: "no id" }, { mode: "stored" })).toBeNull();
    expect(normalizeProject({ id: "x" }, { mode: "import" })).toBeNull();
  });

  it("gives imports a new id and leaves the YouTube video link behind", () => {
    const p = normalizeProject({ id: "prj_old", name: "Imported", youtube: { videoId: "abc123def", settings: {} }, updatedAt: 5 }, { mode: "import", now: NOW })!;
    expect(p.id).not.toBe("prj_old");
    expect(p.id.startsWith("prj")).toBe(true);
    expect(p.updatedAt).toBe(NOW);
    expect(p.youtube?.videoId).toBeNull();
  });

  it("keeps the YouTube link on stored projects", () => {
    expect(normalizeProject({ id: "p", name: "x", youtube: { videoId: "abc123def", settings: {} } }, { mode: "stored" })!.youtube?.videoId).toBe("abc123def");
  });
});
