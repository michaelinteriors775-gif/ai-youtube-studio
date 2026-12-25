import { normalizeScript, normalizeStoryboard, spokenText } from "@/lib/docs";
import { newId } from "@/lib/format";
import type { NarrationDoc, NarrationSegment, NarrationTake, PauseStyle, Project, SegmentBreak, VoiceProfile } from "@/lib/types";
import { normalizeVoiceSettings } from "./protocol";

/** Segments longer than this are split further so one regeneration stays cheap. */
const MAX_SEGMENT_CHARS = 600;
/** Fragments shorter than this ("Yes." "Look.") are joined to the previous sentence. */
const MIN_SEGMENT_CHARS = 18;

export const PAUSES: Record<PauseStyle, Record<SegmentBreak, number>> = {
  tight: { sentence: 0.12, paragraph: 0.4, scene: 0.6 },
  natural: { sentence: 0.28, paragraph: 0.7, scene: 1.0 },
  relaxed: { sentence: 0.45, paragraph: 1.0, scene: 1.4 },
};

export const PAUSE_LABELS: Record<PauseStyle, string> = { tight: "Tight", natural: "Natural", relaxed: "Relaxed" };

export function emptyNarration(): NarrationDoc {
  return { profileId: null, source: "script", segments: [], pause: "natural", sourceUpdatedAt: null, updatedAt: 0 };
}

/** Fingerprint of everything that changes how a take sounds. */
export function voiceKey(p: Pick<VoiceProfile, "provider" | "voiceId" | "modelId" | "settings">): string {
  const s = p.settings;
  return [p.provider, p.voiceId, p.modelId, s.stability, s.similarity, s.style, s.speed, s.speakerBoost ? 1 : 0].join("|");
}

export type TakeState = "missing" | "ready" | "text-changed" | "voice-changed";

export function takeState(seg: NarrationSegment, key: string | null): TakeState {
  if (!seg.take) return "missing";
  if (seg.take.text !== seg.text) return "text-changed";
  if (key && seg.take.voiceKey !== key) return "voice-changed";
  return "ready";
}

/* ------------------------------ Sentence splitting ------------------------------ */

function rawSentences(text: string): string[] {
  const Seg = typeof Intl !== "undefined" ? (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter : undefined;
  if (Seg) {
    return [...new Seg(undefined, { granularity: "sentence" }).segment(text)].map((s) => s.segment.trim()).filter(Boolean);
  }
  return (text.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

function splitLong(s: string): string[] {
  if (s.length <= MAX_SEGMENT_CHARS) return [s];
  const out: string[] = [];
  let rest = s;
  while (rest.length > MAX_SEGMENT_CHARS) {
    const window = rest.slice(0, MAX_SEGMENT_CHARS);
    const cut = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "), window.lastIndexOf(" — "));
    const at = cut > MAX_SEGMENT_CHARS * 0.4 ? cut + 1 : window.lastIndexOf(" ") > 0 ? window.lastIndexOf(" ") : MAX_SEGMENT_CHARS;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export function splitSentences(paragraph: string): string[] {
  const merged: string[] = [];
  for (const s of rawSentences(paragraph)) {
    if (merged.length && (s.length < MIN_SEGMENT_CHARS || merged[merged.length - 1].length < MIN_SEGMENT_CHARS) && merged[merged.length - 1].length + s.length < MAX_SEGMENT_CHARS) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${s}`;
    } else merged.push(s);
  }
  return merged.flatMap(splitLong);
}

/** Spoken paragraphs: headings and [cues] removed, whitespace collapsed. */
function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => spokenText(p).replace(/\s+/g, " ").trim())
    .filter((p) => /[\p{L}\p{N}]/u.test(p));
}

function segmentsFor(text: string, sceneId: string | null, last: SegmentBreak): NarrationSegment[] {
  const out: NarrationSegment[] = [];
  const paras = paragraphs(text);
  paras.forEach((p, pi) => {
    const sentences = splitSentences(p);
    sentences.forEach((s, si) => {
      const end = si === sentences.length - 1;
      out.push({ id: newId("seg"), text: s, sceneId, breakAfter: end ? (pi === paras.length - 1 ? last : "paragraph") : "sentence", take: null });
    });
  });
  return out;
}

/** Fresh segments from the script or the storyboard narration. */
export function buildSegments(project: Project, source: NarrationDoc["source"]): NarrationSegment[] {
  if (source === "storyboard") {
    const board = normalizeStoryboard(project.storyboard);
    return board.scenes.flatMap((scene) => segmentsFor(scene.narration, scene.id, "scene"));
  }
  return segmentsFor(normalizeScript(project.script, project).text, null, "paragraph");
}

export function sourceUpdatedAt(project: Project, source: NarrationDoc["source"]): number | null {
  return source === "storyboard" ? (project.storyboard?.updatedAt ?? null) : (project.script?.updatedAt ?? null);
}

/**
 * Rebuilds segments but keeps every existing take whose text is unchanged, so
 * editing one paragraph of the script does not throw away all generated audio.
 * Returns the take ids that are no longer used, for deletion.
 */
export function reconcile(previous: NarrationSegment[], next: NarrationSegment[]): { segments: NarrationSegment[]; dropped: string[] } {
  const pool = new Map<string, NarrationTake[]>();
  for (const s of previous) {
    if (!s.take) continue;
    const list = pool.get(s.take.text) ?? [];
    list.push(s.take);
    pool.set(s.take.text, list);
  }
  const segments = next.map((s) => {
    const take = pool.get(s.text)?.shift() ?? null;
    return take ? { ...s, take } : s;
  });
  const dropped = [...pool.values()].flat().map((t) => t.id);
  return { segments, dropped };
}

/* -------------------------------- Normalisation -------------------------------- */

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);

function normalizeTake(raw: unknown): NarrationTake | null {
  if (!isObj(raw) || typeof raw.id !== "string" || typeof raw.text !== "string") return null;
  return {
    id: raw.id,
    text: raw.text,
    voiceKey: str(raw.voiceKey),
    mime: str(raw.mime, "audio/mpeg"),
    duration: typeof raw.duration === "number" && raw.duration > 0 ? raw.duration : 0,
    peaks: Array.isArray(raw.peaks) ? raw.peaks.filter((n): n is number => typeof n === "number").slice(0, 200) : [],
    characterCost: typeof raw.characterCost === "number" ? raw.characterCost : null,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : 0,
  };
}

/** `dropTakes` is used for imports and copies, whose audio is not carried over. */
export function normalizeNarration(raw: unknown, opts: { dropTakes?: boolean } = {}): NarrationDoc {
  const base = emptyNarration();
  if (!isObj(raw)) return base;
  const breaks: SegmentBreak[] = ["sentence", "paragraph", "scene"];
  const segments = (Array.isArray(raw.segments) ? raw.segments : [])
    .filter(isObj)
    .filter((s) => typeof s.text === "string" && s.text.trim())
    .map((s) => ({
      id: str(s.id) || newId("seg"),
      text: str(s.text),
      sceneId: typeof s.sceneId === "string" ? s.sceneId : null,
      breakAfter: breaks.includes(s.breakAfter as SegmentBreak) ? (s.breakAfter as SegmentBreak) : "sentence",
      take: opts.dropTakes ? null : normalizeTake(s.take),
    }));
  return {
    profileId: typeof raw.profileId === "string" ? raw.profileId : null,
    source: raw.source === "storyboard" ? "storyboard" : "script",
    segments,
    pause: raw.pause === "tight" || raw.pause === "relaxed" ? raw.pause : "natural",
    sourceUpdatedAt: typeof raw.sourceUpdatedAt === "number" ? raw.sourceUpdatedAt : null,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
  };
}

export function normalizeProfile(raw: unknown): VoiceProfile | null {
  if (!isObj(raw) || typeof raw.id !== "string" || typeof raw.voiceId !== "string") return null;
  return {
    id: raw.id,
    name: str(raw.name, "Voice").slice(0, 80) || "Voice",
    provider: "elevenlabs",
    voiceId: raw.voiceId,
    voiceName: str(raw.voiceName),
    voiceMeta: str(raw.voiceMeta),
    previewUrl: typeof raw.previewUrl === "string" ? raw.previewUrl : null,
    modelId: str(raw.modelId, "eleven_multilingual_v2"),
    settings: normalizeVoiceSettings(raw.settings),
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
  };
}

/* ---------------------------------- Summaries ---------------------------------- */

export function narrationStats(doc: NarrationDoc, key: string | null) {
  let ready = 0;
  let outdated = 0;
  let seconds = 0;
  let pendingChars = 0;
  for (const s of doc.segments) {
    const st = takeState(s, key);
    if (st === "ready") ready++;
    else if (st !== "missing") outdated++;
    if (st !== "ready") pendingChars += s.text.length;
    if (s.take) seconds += s.take.duration + PAUSES[doc.pause][s.breakAfter];
  }
  return { total: doc.segments.length, ready, outdated, missing: doc.segments.length - ready - outdated, seconds, pendingChars, totalChars: doc.segments.reduce((a, s) => a + s.text.length, 0) };
}

/** Text around a segment, sent so sentence-by-sentence audio keeps natural intonation. */
export function neighbours(segments: NarrationSegment[], index: number): { previousText?: string; nextText?: string } {
  const prev = segments[index - 1];
  const next = segments[index + 1];
  const sameScene = (s?: NarrationSegment) => s && s.sceneId === segments[index].sceneId;
  return {
    previousText: sameScene(prev) && prev!.breakAfter !== "scene" ? prev!.text.slice(-400) : undefined,
    nextText: sameScene(next) && segments[index].breakAfter !== "scene" ? next!.text.slice(0, 400) : undefined,
  };
}
