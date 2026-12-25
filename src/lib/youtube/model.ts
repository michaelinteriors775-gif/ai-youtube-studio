import { DESCRIPTION_MAX, TAGS_MAX, tagsLength, TITLE_MAX } from "@/lib/seo/model";
import type { Privacy, VideoMeta } from "./protocol";

/** Validates metadata the same way in the browser (before upload) and on the server. */
export function metaProblems(m: VideoMeta, now = Date.now()): string[] {
  const out: string[] = [];
  const title = m.title.trim();
  if (!title) out.push("Add a title.");
  if (title.length > TITLE_MAX) out.push(`The title is ${title.length} characters; YouTube allows ${TITLE_MAX}.`);
  if (/[<>]/.test(m.title)) out.push("Remove < and > from the title; YouTube doesn't allow them.");
  if (m.description.length > DESCRIPTION_MAX) out.push(`The description is ${m.description.length.toLocaleString()} characters; YouTube allows ${DESCRIPTION_MAX.toLocaleString()}.`);
  if (/[<>]/.test(m.description)) out.push("Remove < and > from the description; YouTube doesn't allow them.");
  if (tagsLength(m.tags) > TAGS_MAX) out.push(`Tags use ${tagsLength(m.tags)} of ${TAGS_MAX} characters.`);
  if (!/^\d+$/.test(m.categoryId)) out.push("Choose a category.");
  if (m.publishAt) {
    const t = Date.parse(m.publishAt);
    if (!Number.isFinite(t)) out.push("The scheduled time isn't valid.");
    else if (t < now + 60_000) out.push("Pick a publish time in the future.");
    if (m.privacy !== "private") out.push("Scheduled videos must be uploaded as private.");
  }
  return out;
}

const PRIVACIES: Privacy[] = ["private", "unlisted", "public"];

/** Parses untrusted JSON into VideoMeta, or returns a message. */
export function parseMeta(raw: unknown): { ok: true; meta: VideoMeta } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object") return { ok: false, message: "Missing video details." };
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  if (typeof r.madeForKids !== "boolean") return { ok: false, message: "Say whether the video is made for kids; YouTube requires it." };
  const privacy = PRIVACIES.includes(r.privacy as Privacy) ? (r.privacy as Privacy) : null;
  if (!privacy) return { ok: false, message: "Choose a visibility." };
  const meta: VideoMeta = {
    title: str(r.title, 200),
    description: str(r.description, 6000),
    tags: Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === "string").map((t) => t.trim()).filter(Boolean).slice(0, 120) : [],
    categoryId: str(r.categoryId, 8),
    defaultLanguage: str(r.defaultLanguage, 16),
    defaultAudioLanguage: str(r.defaultAudioLanguage, 16),
    privacy,
    publishAt: typeof r.publishAt === "string" && r.publishAt ? r.publishAt : null,
    madeForKids: r.madeForKids,
    syntheticMedia: r.syntheticMedia === true,
    license: r.license === "creativeCommon" ? "creativeCommon" : "youtube",
    embeddable: r.embeddable !== false,
    publicStats: r.publicStats !== false,
  };
  const problems = metaProblems(meta);
  return problems.length ? { ok: false, message: problems[0] } : { ok: true, meta };
}

/** "PT1H2M3S" → seconds. */
export function isoDurationSeconds(iso: string | null): number | null {
  if (!iso) return null;
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!m) return null;
  return (+(m[1] ?? 0)) * 86400 + (+(m[2] ?? 0)) * 3600 + (+(m[3] ?? 0)) * 60 + +(m[4] ?? 0);
}

export const studioUrl = (videoId: string) => `https://studio.youtube.com/video/${encodeURIComponent(videoId)}/edit`;
export const watchUrl = (videoId: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
