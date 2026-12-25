/**
 * Defaults and normalisers for the Phase 2 documents stored on a project.
 * Normalisers accept anything (older saves, imports, model output) and return
 * a complete, well-typed document.
 */

import { newId } from "@/lib/format";
import type { Character, Packaging, Project, Scene, ScriptDoc, ScriptSettings, StoryboardDoc, VideoFormat, VideoIdea } from "@/lib/types";

export const TONES = ["Conversational", "Dramatic", "Mysterious", "Educational", "Inspirational", "Humorous", "Calm & reflective", "Energetic", "Investigative"];

export const STRUCTURES: { id: string; label: string; hint: string }[] = [
  { id: "hook-journey-payoff", label: "Hook → journey → payoff", hint: "General purpose. Rising stakes towards a clear payoff." },
  { id: "three-act", label: "Three acts", hint: "Setup, confrontation, resolution." },
  { id: "problem-solution", label: "Problem → solution", hint: "Tutorials, explainers, how-tos." },
  { id: "mystery", label: "Mystery reveal", hint: "Open question, clues, reveal." },
  { id: "countdown", label: "Countdown", hint: "Top-10 style lists building to #1." },
  { id: "hero-journey", label: "Hero's journey", hint: "Biographies and transformation stories." },
  { id: "listicle", label: "Numbered points", hint: "Facts, tips and lessons in a logical order." },
];

export const ANIMATION_STYLES = ["Slow parallax", "Ken Burns zoom", "Subtle loop", "Full motion", "Motion graphics", "Static hold", "Map / diagram animation"];

const DEFAULT_DURATION: Record<VideoFormat, number> = {
  "long-form": 10,
  short: 0.75,
  documentary: 15,
  educational: 8,
  explainer: 6,
  storytelling: 12,
  "top-10": 12,
  facts: 8,
};

const DEFAULT_STRUCTURE: Partial<Record<VideoFormat, string>> = {
  "top-10": "countdown",
  storytelling: "three-act",
  explainer: "problem-solution",
  educational: "problem-solution",
  facts: "listicle",
  documentary: "mystery",
};

export function defaultSettings(format: VideoFormat): ScriptSettings {
  return {
    format,
    durationMin: DEFAULT_DURATION[format] ?? 8,
    tone: format === "documentary" ? "Calm & reflective" : "Conversational",
    audience: "",
    style: "",
    language: "English",
    wordsPerMinute: format === "short" ? 170 : 150,
  };
}

export function emptyPackaging(): Packaging {
  return { title: "", titleOptions: [], description: "", hashtags: [], keywords: [], hooks: [], outros: [] };
}

const s = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const n = (v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : fallback;
};
const sl = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const o = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function normalizeSettings(raw: unknown, format: VideoFormat): ScriptSettings {
  const d = defaultSettings(format);
  const r = o(raw);
  return {
    format: s(r.format, d.format) || d.format,
    durationMin: n(r.durationMin, d.durationMin, 0.25, 180),
    tone: s(r.tone, d.tone),
    audience: s(r.audience),
    style: s(r.style),
    language: s(r.language, d.language) || d.language,
    wordsPerMinute: n(r.wordsPerMinute, d.wordsPerMinute, 80, 220),
  };
}

export function normalizeIdeas(raw: unknown): VideoIdea[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => o(x))
    .filter((x) => typeof x.title === "string" && x.title.trim())
    .map((x) => ({ title: s(x.title).trim(), angle: s(x.angle), hook: s(x.hook), whyItWorks: s(x.whyItWorks) }));
}

export function normalizeScript(raw: unknown, project: Pick<Project, "format" | "name">): ScriptDoc {
  const r = o(raw);
  const p = o(r.packaging);
  return {
    text: s(r.text),
    updatedAt: n(r.updatedAt, 0),
    topic: s(r.topic, project.name),
    structure: s(r.structure, DEFAULT_STRUCTURE[project.format] ?? "hook-journey-payoff") || "hook-journey-payoff",
    settings: normalizeSettings(r.settings, project.format),
    writerNotes: s(r.writerNotes),
    research: s(r.research),
    useResearch: r.useResearch !== false,
    ideas: normalizeIdeas(r.ideas),
    packaging: {
      title: s(p.title),
      titleOptions: sl(p.titleOptions),
      description: s(p.description),
      hashtags: sl(p.hashtags),
      keywords: sl(p.keywords),
      hooks: sl(p.hooks),
      outros: sl(p.outros),
    },
  };
}

export function blankScene(partial: Partial<Scene> = {}): Scene {
  return {
    id: newId("scn"),
    title: "",
    narration: "",
    visual: "",
    imagePrompt: "",
    animationPrompt: "",
    animationStyle: "",
    durationSec: 5,
    camera: "",
    music: "",
    sfx: "",
    characterIds: [],
    notes: "",
    imageAssetId: null,
    videoAssetId: null,
    ...partial,
  };
}

export function normalizeScene(raw: unknown): Scene {
  const r = o(raw);
  return blankScene({
    id: s(r.id) || newId("scn"),
    title: s(r.title),
    narration: s(r.narration),
    visual: s(r.visual),
    imagePrompt: s(r.imagePrompt),
    animationPrompt: s(r.animationPrompt),
    animationStyle: s(r.animationStyle),
    durationSec: Math.round(n(r.durationSec, 5, 1, 600)),
    camera: s(r.camera),
    music: s(r.music),
    sfx: s(r.sfx),
    characterIds: sl(r.characterIds),
    notes: s(r.notes),
    imageAssetId: s(r.imageAssetId) || null,
    videoAssetId: s(r.videoAssetId) || null,
  });
}

export function normalizeCharacter(raw: unknown): Character | null {
  const r = o(raw);
  const name = s(r.name).trim();
  if (!name) return null;
  return { id: s(r.id) || newId("chr"), name, appearance: s(r.appearance), referenceAssetId: s(r.referenceAssetId) || null };
}

export function normalizeStoryboard(raw: unknown): StoryboardDoc {
  const r = o(raw);
  return {
    scenes: Array.isArray(r.scenes) ? r.scenes.map(normalizeScene) : [],
    characters: Array.isArray(r.characters) ? r.characters.map(normalizeCharacter).filter((c): c is Character => c !== null) : [],
    visualStyle: s(r.visualStyle),
    updatedAt: n(r.updatedAt, 0),
    scriptUpdatedAt: typeof r.scriptUpdatedAt === "number" ? r.scriptUpdatedAt : null,
  };
}

/* --------------------------------- Measures ---------------------------------- */

/** Words that will be spoken: ignores "## headings" and [bracketed cues]. */
export function spokenText(script: string): string {
  return script
    .split("\n")
    .filter((l) => !/^\s*#{1,6}\s/.test(l))
    .join("\n")
    .replace(/\[[^\]]*\]/g, " ");
}

export function wordCount(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

export function spokenWordCount(script: string): number {
  return wordCount(spokenText(script));
}

/** Seconds needed to narrate `text` at `wpm`. */
export function narrationSeconds(text: string, wpm: number): number {
  return Math.round((spokenWordCount(text) / Math.max(60, wpm)) * 60);
}

export function sceneSummary(scene: Scene, index: number): string {
  return `#${index + 1} ${scene.title || "Untitled"}: ${scene.visual || scene.narration.slice(0, 160)}`;
}

/** Image prompt with the visual style and the full description of each character shown. */
export function composeImagePrompt(scene: Scene, board: Pick<StoryboardDoc, "characters" | "visualStyle">, aspect: string): string {
  const chars = board.characters.filter((c) => scene.characterIds.includes(c.id) && c.appearance.trim());
  const parts = [scene.imagePrompt.trim()];
  for (const c of chars) {
    if (!scene.imagePrompt.includes(c.appearance.trim())) parts.push(`${c.name}: ${c.appearance.trim()}`);
  }
  if (board.visualStyle.trim() && !scene.imagePrompt.toLowerCase().includes(board.visualStyle.trim().toLowerCase())) {
    parts.push(`Style: ${board.visualStyle.trim()}`);
  }
  parts.push(`Aspect ratio ${aspect}`);
  return parts.filter(Boolean).join("\n");
}
