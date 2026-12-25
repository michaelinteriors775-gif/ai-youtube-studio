import { normalizeScript, normalizeStoryboard } from "@/lib/docs";
import { normalizeTimeline } from "@/lib/editor/model";
import { newId } from "@/lib/format";
import { normalizeSeo } from "@/lib/seo/model";
import { normalizeThumbnail } from "@/lib/thumbnail/model";
import { PROJECT_STATUSES, VIDEO_FORMATS, type AspectRatio, type ExportSettings, type Project, type VideoFormat } from "@/lib/types";
import { normalizeNarration } from "@/lib/voice/narration";
import { forkYouTube, normalizeYouTube } from "@/lib/youtube/project";

const str = (v: unknown, max: number, d = "") => (typeof v === "string" ? v.slice(0, max) : d);
const time = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : d);

function exportSettings(raw: unknown, format: VideoFormat): ExportSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const fallbackAspect = VIDEO_FORMATS.find((f) => f.id === format)?.aspect ?? "16:9";
  const aspects: AspectRatio[] = ["16:9", "9:16", "1:1"];
  return {
    resolution: r.resolution === "720p" || r.resolution === "2160p" ? r.resolution : "1080p",
    fps: r.fps === 24 || r.fps === 60 ? r.fps : 30,
    aspect: aspects.includes(r.aspect as AspectRatio) ? (r.aspect as AspectRatio) : fallbackAspect,
  };
}

export interface NormalizeOptions {
  /**
   * "stored": a record from this browser's database (keeps its id and links).
   * "import": a file from elsewhere (new id; narration audio and the YouTube
   * link stay behind, publish settings are kept).
   */
  mode: "stored" | "import";
  now?: number;
}

/**
 * Turns anything that claims to be a project into a valid Project, filling in
 * missing fields and dropping bad values, so an old or hand-edited record can't
 * break the pages that show it. Returns null when it isn't a project at all.
 */
export function normalizeProject(raw: unknown, opts: NormalizeOptions): Project | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== "string") return null;
  if (opts.mode === "stored" && (typeof r.id !== "string" || !r.id)) return null;
  const now = opts.now ?? Date.now();

  const format = VIDEO_FORMATS.some((f) => f.id === r.format) ? (r.format as VideoFormat) : "long-form";
  const base = {
    name: r.name.trim().slice(0, 200) || "Untitled project",
    format,
  };
  const createdAt = time(r.createdAt, now);
  return {
    id: opts.mode === "stored" ? (r.id as string) : newId("prj"),
    schemaVersion: 1,
    name: base.name,
    description: str(r.description, 5000),
    niche: str(r.niche, 200),
    format,
    status: PROJECT_STATUSES.some((s) => s.id === r.status) ? (r.status as Project["status"]) : "idea",
    targetDate: typeof r.targetDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.targetDate) ? r.targetDate : null,
    notes: str(r.notes, 100_000),
    createdAt,
    updatedAt: opts.mode === "import" ? now : time(r.updatedAt, createdAt),
    exportSettings: exportSettings(r.exportSettings, format),
    script: r.script ? normalizeScript(r.script, base) : null,
    storyboard: r.storyboard ? normalizeStoryboard(r.storyboard) : null,
    // Exports carry narration text and settings but not audio.
    narration: r.narration ? normalizeNarration(r.narration, { dropTakes: opts.mode === "import" }) : null,
    // Kept for backups restored in the same browser; media not found here shows as missing.
    timeline: normalizeTimeline(r.timeline),
    thumbnail: normalizeThumbnail(r.thumbnail),
    thumbnailAssetId: typeof r.thumbnailAssetId === "string" ? r.thumbnailAssetId : null,
    seo: normalizeSeo(r.seo),
    youtube: opts.mode === "import" ? forkYouTube(r.youtube) : normalizeYouTube(r.youtube),
  };
}
