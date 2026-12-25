/**
 * YouTube metadata: limits, checks, chapters and the assembled description.
 *
 * Limits come from YouTube's Help pages and the Data API `videos` resource:
 * - title: 100 characters, no < or >;
 * - description: 5,000 characters, no < or >;
 * - tags: 500 characters in total, where each separator counts and a tag
 *   containing spaces counts as if wrapped in quotes (+2);
 * - hashtags: up to three of the description's hashtags appear by the title;
 *   more than 60 and YouTube ignores all of them;
 * - chapters: first timestamp 0:00, at least three, ascending, each at least
 *   10 seconds long.
 * The checks below are rules and conventions, not predictions of clicks or
 * ranking, and the UI says so.
 */

import { clipEnd, type TimelineDoc, type VisualClip } from "@/lib/editor/model";
import type { Asset, LicenseKind, Project, Scene, SeoDoc } from "@/lib/types";
import { normalizeScript, normalizeStoryboard } from "@/lib/docs";

export const TITLE_MAX = 100;
/** Roughly what most search results show before cutting a title. */
export const TITLE_VISIBLE = 60;
export const DESCRIPTION_MAX = 5000;
export const TAGS_MAX = 500;
export const HASHTAGS_MAX = 60;
export const CHAPTER_MIN_SECONDS = 10;

/* ---------------------------------- Document ---------------------------------- */

export function emptySeo(): SeoDoc {
  return {
    title: "",
    titleOptions: [],
    keyword: "",
    summary: "",
    footer: "",
    hashtags: [],
    tags: [],
    includeChapters: true,
    includeCredits: true,
    chapterNames: {},
    updatedAt: Date.now(),
  };
}

const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown, max: number, len: number) =>
  (Array.isArray(v) ? v : [])
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim().slice(0, len))
    .filter(Boolean)
    .slice(0, max);

export function normalizeSeo(raw: unknown): SeoDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const names: Record<string, string> = {};
  if (r.chapterNames && typeof r.chapterNames === "object") {
    for (const [k, v] of Object.entries(r.chapterNames as Record<string, unknown>).slice(0, 200)) if (typeof v === "string") names[k.slice(0, 40)] = v.slice(0, 100);
  }
  return {
    title: s(r.title, 300),
    titleOptions: list(r.titleOptions, 30, 300),
    keyword: s(r.keyword, 120),
    summary: s(r.summary, 6000),
    footer: s(r.footer, 6000),
    hashtags: list(r.hashtags, 80, 100).map(normalizeHashtag).filter(Boolean),
    tags: list(r.tags, 120, 120),
    includeChapters: r.includeChapters !== false,
    includeCredits: r.includeCredits !== false,
    chapterNames: names,
    updatedAt: typeof r.updatedAt === "number" ? r.updatedAt : Date.now(),
  };
}

/** Starting point for a project's SEO, from Script Studio's packaging when there is one. */
export function seedSeo(project: Project): SeoDoc {
  const doc = emptySeo();
  if (!project.script) return { ...doc, title: project.name };
  const p = normalizeScript(project.script, project).packaging;
  return {
    ...doc,
    title: p.title || project.name,
    titleOptions: p.titleOptions,
    summary: stripChapters(p.description),
    hashtags: p.hashtags.map(normalizeHashtag).filter(Boolean),
    tags: p.keywords,
    keyword: p.keywords[0] ?? "",
  };
}

/** Script Studio's descriptions include placeholder chapters; real ones are added here. */
export function stripChapters(text: string): string {
  return text
    .replace(/\n*(chapters|timestamps)\s*:?\s*\n(\s*\(?\d{1,2}:\d{2}(:\d{2})?\)?[^\n]*\n?)+/gi, "\n")
    .replace(/^\s*\d{1,2}:\d{2}(:\d{2})?\s+[^\n]*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function normalizeHashtag(tag: string): string {
  const t = tag.trim().replace(/^#+/, "").replace(/[\s#,]+/g, "");
  return t ? `#${t.slice(0, 99)}` : "";
}

/* ----------------------------------- Checks ----------------------------------- */

export type CheckLevel = "error" | "warn" | "ok" | "info";
export interface Check {
  level: CheckLevel;
  text: string;
}

const hasAngle = (t: string) => /[<>]/.test(t);
const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/** Whole-phrase, case-insensitive match. */
export function containsPhrase(text: string, phrase: string): boolean {
  const p = words(phrase);
  if (!p.length) return false;
  const w = words(text);
  for (let i = 0; i + p.length <= w.length; i++) if (p.every((x, j) => w[i + j] === x)) return true;
  return false;
}

export function titleChecks(title: string, keyword: string): Check[] {
  const t = title.trim();
  const out: Check[] = [];
  if (!t) return [{ level: "error", text: "Add a title." }];
  if (t.length > TITLE_MAX) out.push({ level: "error", text: `${t.length} characters: YouTube allows ${TITLE_MAX}.` });
  else if (t.length > TITLE_VISIBLE) out.push({ level: "warn", text: `${t.length} characters: search results often cut titles after about ${TITLE_VISIBLE}, so put the important words first.` });
  else out.push({ level: "ok", text: `${t.length} characters: fits in most search results.` });
  if (hasAngle(t)) out.push({ level: "error", text: "YouTube doesn't allow < or > in titles." });
  if (keyword.trim()) {
    if (!containsPhrase(t, keyword)) out.push({ level: "warn", text: `Doesn't contain the search phrase “${keyword.trim()}”.` });
    else {
      const at = t.toLowerCase().indexOf(words(keyword)[0] ?? "");
      out.push(at >= 0 && at <= 30 ? { level: "ok", text: "Search phrase appears early." } : { level: "info", text: "Search phrase appears late; earlier is easier to spot when the title is cut." });
    }
  }
  const caps = (t.match(/\b[A-Z]{3,}\b/g) ?? []).length;
  if (caps >= 3) out.push({ level: "warn", text: `${caps} words in capitals: a lot of capitals can read as shouting.` });
  if (/(!|\?){2,}/.test(t)) out.push({ level: "info", text: "Repeated punctuation (!! or ??) is often seen as clickbait." });
  if (/#\w/.test(t)) out.push({ level: "info", text: "Hashtags in the title replace the ones YouTube shows from the description." });
  return out;
}

/** Tag length as YouTube counts it: separators count, and tags with spaces count their quotes. */
export function tagsLength(tags: string[]): number {
  const clean = tags.map((t) => t.trim()).filter(Boolean);
  if (!clean.length) return 0;
  return clean.reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0), 0) + (clean.length - 1);
}

export function tagChecks(tags: string[]): Check[] {
  const out: Check[] = [];
  const n = tagsLength(tags);
  if (!tags.length) return [{ level: "info", text: "Tags are optional; YouTube says they play a minimal role in discovery. They help with common misspellings." }];
  out.push(n > TAGS_MAX ? { level: "error", text: `${n} of ${TAGS_MAX} characters: remove some tags.` } : { level: "ok", text: `${n} of ${TAGS_MAX} characters.` });
  const long = tags.filter((t) => t.length > 100);
  if (long.length) out.push({ level: "warn", text: `${long.length} tag${long.length === 1 ? " is" : "s are"} over 100 characters; YouTube drops those.` });
  const seen = new Set<string>();
  const dup = tags.filter((t) => {
    const k = t.toLowerCase().trim();
    if (seen.has(k)) return true;
    seen.add(k);
    return false;
  });
  if (dup.length) out.push({ level: "warn", text: `Duplicate tags: ${[...new Set(dup)].join(", ")}.` });
  if (tags.some((t) => hasAngle(t))) out.push({ level: "error", text: "Tags can't contain < or >." });
  return out;
}

export function hashtagChecks(hashtags: string[]): Check[] {
  if (!hashtags.length) return [{ level: "info", text: "No hashtags. Up to three from the description can appear by the title." }];
  const out: Check[] = [];
  if (hashtags.length > HASHTAGS_MAX) out.push({ level: "error", text: `${hashtags.length} hashtags: with more than ${HASHTAGS_MAX}, YouTube ignores all of them.` });
  else if (hashtags.length > 15) out.push({ level: "warn", text: `${hashtags.length} hashtags. YouTube shows up to three by the title; a few focused ones are clearer.` });
  else out.push({ level: "ok", text: `${hashtags.length} hashtag${hashtags.length === 1 ? "" : "s"}. YouTube picks up to three of them to show by the title.` });
  return out;
}

/* ---------------------------------- Chapters ---------------------------------- */

export interface Chapter {
  /** Scene id (or "intro" for a chapter added at 0:00). */
  key: string;
  start: number;
  name: string;
}

export interface ChapterPlan {
  chapters: Chapter[];
  /** "edit": times from the Video Editor timeline. "estimate": from storyboard durations. */
  source: "edit" | "estimate" | "none";
  /** Scenes merged into the previous chapter because they were under 10 s. */
  merged: number;
  problems: string[];
}

/**
 * Scene start times in the edit: the first visual clip of each storyboard scene.
 * Clips carry their scene id from Phase 7 on; for edits assembled earlier, a clip
 * showing a scene's chosen image or clip is matched to that scene instead.
 */
export function sceneStartsInEdit(doc: TimelineDoc | null, scenes: Pick<Scene, "id" | "imageAssetId" | "videoAssetId">[]): Map<string, number> {
  const starts = new Map<string, number>();
  if (!doc) return starts;
  const visual = doc.clips.filter((c): c is VisualClip => c.type === "visual").sort((a, b) => a.start - b.start);
  if (visual.some((c) => c.sceneId)) {
    for (const c of visual) if (c.sceneId && !starts.has(c.sceneId)) starts.set(c.sceneId, c.start);
    return starts;
  }
  // Untagged edit: walk clips and scenes in order together, so a picture used
  // by several scenes still matches the right one.
  let j = 0;
  for (const c of visual) {
    for (let k = j; k < scenes.length; k++) {
      if (scenes[k].imageAssetId !== c.assetId && scenes[k].videoAssetId !== c.assetId) continue;
      if (!starts.has(scenes[k].id)) starts.set(scenes[k].id, c.start);
      j = k;
      break;
    }
  }
  return starts;
}

export function planChapters(project: Project, timeline: TimelineDoc | null, names: Record<string, string>): ChapterPlan {
  const board = normalizeStoryboard(project.storyboard);
  if (!board.scenes.length) return { chapters: [], source: "none", merged: 0, problems: ["Chapters come from the storyboard's scenes; this project has none yet."] };

  let raw: Chapter[] = [];
  let source: ChapterPlan["source"] = "estimate";
  let end = 0;
  const starts = sceneStartsInEdit(timeline, board.scenes);
  if (timeline && starts.size) {
    source = "edit";
    end = Math.max(0, ...timeline.clips.map(clipEnd));
    raw = board.scenes.filter((sc) => starts.has(sc.id)).map((sc, i) => ({ key: sc.id, start: starts.get(sc.id)!, name: names[sc.id] ?? (sc.title.trim() || `Part ${i + 1}`) }));
  } else {
    let t = 0;
    raw = board.scenes.map((sc, i) => {
      const c = { key: sc.id, start: t, name: names[sc.id] ?? (sc.title.trim() || `Part ${i + 1}`) };
      t += Math.max(0, sc.durationSec);
      return c;
    });
    end = t;
  }
  raw.sort((a, b) => a.start - b.start);
  if (raw.length && raw[0].start > 0.5) raw.unshift({ key: "intro", start: 0, name: names.intro ?? "Intro" });
  if (raw.length) raw[0] = { ...raw[0], start: 0 };

  // Every chapter must run at least 10 s. Repeatedly fold the shortest one into
  // its neighbour: into the chapter before it, or for the first chapter, take in
  // the next one. The merged chapter keeps the name of the longer part.
  const chapters = raw.filter((c, i) => i === 0 || c.start > raw[i - 1].start);
  let merged = raw.length - chapters.length;
  const lengthOf = (i: number) => (i + 1 < chapters.length ? chapters[i + 1].start : end) - chapters[i].start;
  while (chapters.length > 1) {
    let shortest = -1;
    for (let i = 0; i < chapters.length; i++) if (lengthOf(i) < CHAPTER_MIN_SECONDS && (shortest < 0 || lengthOf(i) < lengthOf(shortest))) shortest = i;
    if (shortest < 0) break;
    const into = shortest === 0 ? 0 : shortest - 1;
    const gone = shortest === 0 ? 1 : shortest;
    const name = lengthOf(gone) > lengthOf(into) ? chapters[gone].name : chapters[into].name;
    const key = lengthOf(gone) > lengthOf(into) ? chapters[gone].key : chapters[into].key;
    chapters[into] = { ...chapters[into], name, key };
    chapters.splice(gone, 1);
    merged++;
  }
  const problems: string[] = [];
  if (chapters.length < 3) problems.push(`YouTube needs at least three chapters, each ${CHAPTER_MIN_SECONDS} seconds or longer; this video has ${chapters.length}.`);
  return { chapters, source, merged, problems };
}

export function timestamp(sec: number, long: boolean): string {
  const t = Math.max(0, Math.floor(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, "0");
  return long || h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${String(m).padStart(2, "0")}:${ss}`;
}

/* ----------------------------------- Credits ---------------------------------- */

export const LICENSES: { id: LicenseKind; label: string; needsCredit: boolean; monetizable: boolean | null; help: string }[] = [
  { id: "own", label: "My own work", needsCredit: false, monetizable: true, help: "You made or recorded it, or the studio generated it on this device." },
  { id: "ai-generated", label: "AI-generated", needsCredit: false, monetizable: null, help: "Made with an AI service; that service's terms for your plan decide commercial use." },
  { id: "cc0", label: "CC0 / public domain", needsCredit: false, monetizable: true, help: "No rights reserved; credit is optional." },
  { id: "cc-by", label: "CC BY", needsCredit: true, monetizable: true, help: "Free to use, including commercially, with credit to the author." },
  { id: "cc-by-sa", label: "CC BY-SA", needsCredit: true, monetizable: true, help: "Credit required, and adaptations must use the same licence." },
  { id: "royalty-free", label: "Royalty-free licence", needsCredit: false, monetizable: true, help: "Licensed from a stock library or music service; check its terms for YouTube use and credit." },
  { id: "cc-by-nc", label: "CC BY-NC (non-commercial)", needsCredit: true, monetizable: false, help: "Not allowed in monetised videos or other commercial use." },
  { id: "other", label: "Other licence", needsCredit: false, monetizable: null, help: "Describe the terms in the notes." },
  { id: "unknown", label: "Unknown", needsCredit: false, monetizable: null, help: "Find out where it came from before publishing." },
];

export const licenseInfo = (k: LicenseKind | undefined) => LICENSES.find((l) => l.id === (k ?? "unknown")) ?? LICENSES[LICENSES.length - 1];

/** Credit line for one asset, or null when none is needed and none was written. */
export function creditLine(a: Asset): string | null {
  const l = a.license;
  if (!l) return null;
  if (l.attribution.trim()) return l.attribution.trim();
  if (!licenseInfo(l.kind).needsCredit) return null;
  const parts = [`“${a.name}”`, l.author.trim() && `by ${l.author.trim()}`, licenseInfo(l.kind).label, l.source.trim() && `(${l.source.trim()})`].filter(Boolean);
  return parts.join(" ");
}

/** Assets the edit uses, for credits and licence warnings. */
export function usedAssets(timeline: TimelineDoc | null, assets: Asset[]): Asset[] {
  if (!timeline) return [];
  const ids = new Set<string>();
  for (const c of timeline.clips) {
    if (c.type === "visual") ids.add(c.assetId);
    else if (c.type === "audio" && c.source.kind === "asset") ids.add(c.source.id);
  }
  return assets.filter((a) => ids.has(a.id));
}

/* --------------------------------- Description --------------------------------- */

export function buildDescription(seo: SeoDoc, plan: ChapterPlan, credits: string[]): string {
  const parts: string[] = [];
  if (seo.summary.trim()) parts.push(seo.summary.trim());
  if (seo.includeChapters && plan.chapters.length >= 3) {
    const long = plan.chapters.some((c) => c.start >= 3600);
    parts.push(["Chapters", ...plan.chapters.map((c) => `${timestamp(c.start, long)} ${c.name}`)].join("\n"));
  }
  if (seo.footer.trim()) parts.push(seo.footer.trim());
  if (seo.includeCredits && credits.length) parts.push(["Credits", ...credits].join("\n"));
  if (seo.hashtags.length) parts.push(seo.hashtags.join(" "));
  return parts.join("\n\n");
}

export function descriptionChecks(text: string, keyword: string): Check[] {
  const out: Check[] = [];
  const n = [...text].length;
  if (!text.trim()) return [{ level: "warn", text: "The description is empty." }];
  out.push(n > DESCRIPTION_MAX ? { level: "error", text: `${n.toLocaleString()} of ${DESCRIPTION_MAX.toLocaleString()} characters: shorten it.` } : { level: "ok", text: `${n.toLocaleString()} of ${DESCRIPTION_MAX.toLocaleString()} characters.` });
  if (hasAngle(text)) out.push({ level: "error", text: "YouTube doesn't allow < or > in descriptions." });
  if (keyword.trim()) {
    const opening = text.split("\n").slice(0, 3).join(" ");
    out.push(containsPhrase(opening, keyword) ? { level: "ok", text: "Search phrase is in the opening lines." } : { level: "info", text: "The opening lines show before “…more”; the search phrase isn't in them." });
  }
  return out;
}
