/** Domain types shared by stores, repositories and UI. */

import type { ScriptSettings } from "@/lib/ai/protocol";
import type { TimelineDoc } from "@/lib/editor/model";
import type { ThumbnailDoc } from "@/lib/thumbnail/model";
import type { ImageAspect, ImageProviderId, ImageQuality } from "@/lib/images/protocol";
import type { VideoAspect, VideoProviderId } from "@/lib/video/protocol";
import type { VoiceProviderId, VoiceSettings } from "@/lib/voice/protocol";

export type { ScriptSettings };

export type VideoFormat =
  | "long-form"
  | "short"
  | "documentary"
  | "educational"
  | "explainer"
  | "storytelling"
  | "top-10"
  | "facts";

export type AspectRatio = "16:9" | "9:16" | "1:1";

export type ProjectStatus = "idea" | "scripting" | "production" | "editing" | "ready" | "published";

export const PROJECT_STATUSES: { id: ProjectStatus; label: string }[] = [
  { id: "idea", label: "Idea" },
  { id: "scripting", label: "Scripting" },
  { id: "production", label: "Production" },
  { id: "editing", label: "Editing" },
  { id: "ready", label: "Ready" },
  { id: "published", label: "Published" },
];

export const VIDEO_FORMATS: { id: VideoFormat; label: string; aspect: AspectRatio }[] = [
  { id: "long-form", label: "Long-form video", aspect: "16:9" },
  { id: "short", label: "YouTube Short", aspect: "9:16" },
  { id: "documentary", label: "Documentary", aspect: "16:9" },
  { id: "educational", label: "Educational", aspect: "16:9" },
  { id: "explainer", label: "Explainer", aspect: "16:9" },
  { id: "storytelling", label: "Storytelling", aspect: "16:9" },
  { id: "top-10", label: "Top 10", aspect: "16:9" },
  { id: "facts", label: "Facts & discoveries", aspect: "16:9" },
];

export interface ExportSettings {
  resolution: "720p" | "1080p" | "2160p";
  fps: 24 | 30 | 60;
  aspect: AspectRatio;
}

export interface Project {
  id: string;
  schemaVersion: 1;
  name: string;
  description: string;
  niche: string;
  format: VideoFormat;
  status: ProjectStatus;
  /** ISO date (yyyy-mm-dd) the video is planned to go live. */
  targetDate: string | null;
  notes: string;
  createdAt: number;
  updatedAt: number;
  exportSettings: ExportSettings;
  /** Slots filled by later phases. `null` means "not started". */
  script: ScriptDoc | null;
  storyboard: StoryboardDoc | null;
  narration: NarrationDoc | null;
  /** Video Editor timeline (Phase 6). */
  timeline: TimelineDoc | null;
  /** Thumbnail Studio layers (Phase 7). The exported image is `thumbnailAssetId`. */
  thumbnail: ThumbnailDoc | null;
  thumbnailAssetId: string | null;
  /** Title, description, tags and chapters for upload (Phase 7). */
  seo: SeoDoc | null;
  /** Upload to YouTube and the choices made for it (Phase 8). */
  youtube: YouTubeLink | null;
}

export type AssetKind = "video" | "audio" | "image";

export type AssetSource = "import" | "generated";

export interface Asset {
  id: string;
  name: string;
  kind: AssetKind;
  mime: string;
  size: number;
  createdAt: number;
  updatedAt: number;
  source: AssetSource;
  projectId: string | null;
  tags: string[];
  /** Seconds, for video/audio. */
  duration?: number;
  width?: number;
  height?: number;
  /** Small JPEG/WebP poster for video/image thumbnails. */
  poster?: Blob;
  /** Normalised 0..1 peak values for audio (and video audio track when decodable). */
  waveform?: number[];
  /** Where the file came from and what it may be used for (Phase 7). */
  license?: AssetLicense;
}

export interface Revision {
  id: string;
  projectId: string;
  createdAt: number;
  label: string;
  snapshot: Project;
}

/* --------------------------------- Phase 2 ----------------------------------- */

export interface VideoIdea {
  title: string;
  angle: string;
  hook: string;
  whyItWorks: string;
}

export interface Packaging {
  /** Title the creator picked (Phase 7 SEO and Phase 8 upload reuse it). */
  title: string;
  titleOptions: string[];
  description: string;
  hashtags: string[];
  keywords: string[];
  hooks: string[];
  outros: string[];
}

export interface ScriptDoc {
  text: string;
  updatedAt: number;
  topic: string;
  structure: string;
  settings: ScriptSettings;
  /** Direction for the writer, sent with "Generate script". */
  writerNotes: string;
  research: string;
  useResearch: boolean;
  ideas: VideoIdea[];
  packaging: Packaging;
}

export interface Character {
  id: string;
  name: string;
  /** Reusable appearance description inserted into every image prompt that shows them. */
  appearance: string;
  /** Image used as a reference so this character looks the same in every scene. */
  referenceAssetId: string | null;
}

export interface Scene {
  id: string;
  title: string;
  narration: string;
  visual: string;
  imagePrompt: string;
  animationPrompt: string;
  animationStyle: string;
  durationSec: number;
  camera: string;
  music: string;
  sfx: string;
  characterIds: string[];
  notes: string;
  /** Chosen image for this scene (an asset in the library). */
  imageAssetId: string | null;
  /** Chosen clip for this scene (a video asset in the library). */
  videoAssetId: string | null;
}

export interface StoryboardDoc {
  scenes: Scene[];
  characters: Character[];
  visualStyle: string;
  updatedAt: number;
  /** `script.updatedAt` when the scenes were last generated, to flag a stale storyboard. */
  scriptUpdatedAt: number | null;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  /** Outcome of each proposed action block, by its index in `content`. */
  actions?: Record<number, "applied" | "dismissed">;
  /** Set when the reply stopped early or failed. */
  incomplete?: boolean;
  model?: string;
}

export interface AssistantThread {
  /** Project id, or "studio" for the general thread. */
  id: string;
  messages: ChatMessage[];
  updatedAt: number;
}

/* --------------------------------- Phase 3 ----------------------------------- */

/** A saved voice choice: provider voice + model + settings, reusable across projects. */
export interface VoiceProfile {
  id: string;
  name: string;
  provider: VoiceProviderId;
  voiceId: string;
  voiceName: string;
  /** e.g. "female · british · narration" */
  voiceMeta: string;
  previewUrl: string | null;
  modelId: string;
  settings: VoiceSettings;
  createdAt: number;
  updatedAt: number;
}

/** Generated audio for one segment. The audio itself is in the `takes` store under `id`. */
export interface NarrationTake {
  id: string;
  /** Text that was spoken, to detect edits since. */
  text: string;
  /** Voice + model + settings fingerprint, to detect voice changes since. */
  voiceKey: string;
  mime: string;
  /** Seconds. */
  duration: number;
  /** Normalised 0..1 peaks for a small waveform. */
  peaks: number[];
  characterCost: number | null;
  createdAt: number;
}

export type SegmentBreak = "sentence" | "paragraph" | "scene";

/** One sentence (or short group of sentences) of narration. */
export interface NarrationSegment {
  id: string;
  text: string;
  sceneId: string | null;
  /** Pause after this segment when the narration is joined. */
  breakAfter: SegmentBreak;
  take: NarrationTake | null;
}

export type PauseStyle = "tight" | "natural" | "relaxed";

export interface NarrationDoc {
  profileId: string | null;
  source: "script" | "storyboard";
  segments: NarrationSegment[];
  pause: PauseStyle;
  /** `script.updatedAt` / `storyboard.updatedAt` when segments were built, to flag stale narration. */
  sourceUpdatedAt: number | null;
  updatedAt: number;
}

/* ---------------------------------- Images ---------------------------------- */

export type ImageJobStatus = "running" | "done" | "failed" | "canceled";

/** One press of Generate: the settings used and the images it produced (as library assets). */
export interface ImageJob {
  id: string;
  projectId: string | null;
  sceneId: string | null;
  provider: ImageProviderId;
  model: string;
  /** Prompt as written (style and avoid-list are kept separately). */
  prompt: string;
  style: string;
  negative: string;
  aspect: ImageAspect;
  count: number;
  seed: number | null;
  quality: ImageQuality | null;
  inputAssetIds: string[];
  strength: number | null;
  status: ImageJobStatus;
  /** Provider jobs still being polled (async providers). Lets a reload resume them. */
  remote: string[];
  assetIds: string[];
  error: string | null;
  createdAt: number;
  updatedAt: number;
}

/* ---------------------------------- Video ----------------------------------- */

export type VideoJobStatus = "running" | "done" | "failed" | "canceled";

/**
 * One clip: either a free pan & zoom rendered in this browser ("local") or an
 * AI image-to-video job. The result is a video asset in the library.
 */
export interface VideoJob {
  id: string;
  projectId: string | null;
  sceneId: string | null;
  provider: "local" | VideoProviderId;
  /** AI model id, or the pan & zoom move for local clips. */
  model: string;
  prompt: string;
  negative: string;
  /** Start image (library asset). */
  imageAssetId: string | null;
  duration: number;
  resolution: string;
  aspect: VideoAspect | null;
  audio: boolean;
  seed: number | null;
  /** Pan & zoom strength (local clips only). */
  intensity: number | null;
  /** Estimated provider charge in USD when submitted (null when unknown or free). */
  estimate: number | null;
  status: VideoJobStatus;
  /** Provider job id while it is being polled; lets a reload resume it. */
  remote: string | null;
  assetId: string | null;
  error: string | null;
  createdAt: number;
  updatedAt: number;
}

/* ------------------------------ Licences (Phase 7) ---------------------------- */

export type LicenseKind =
  /** Made by the creator, or generated on this device by the studio. */
  | "own"
  /** Generated by an AI provider under that provider's terms. */
  | "ai-generated"
  | "cc0"
  | "cc-by"
  | "cc-by-sa"
  /** Bought or subscribed (stock library, music service). */
  | "royalty-free"
  /** Creative Commons NonCommercial: not for monetised videos. */
  | "cc-by-nc"
  | "other"
  | "unknown";

export interface AssetLicense {
  kind: LicenseKind;
  /** Creator or rights holder, for attribution. */
  author: string;
  /** Where it came from (page URL or service name). */
  source: string;
  /** Exact credit line to put in the description, when the licence asks for one. */
  attribution: string;
  notes: string;
}

/* --------------------------------- SEO (Phase 7) ------------------------------ */

export interface SeoDoc {
  title: string;
  /** Other candidate titles, kept for comparison. */
  titleOptions: string[];
  /** Search phrase the video should rank for; titles and description are checked for it. */
  keyword: string;
  /** Opening paragraphs of the description. */
  summary: string;
  /** Free text after the chapters (links, socials, sponsor). */
  footer: string;
  hashtags: string[];
  tags: string[];
  includeChapters: boolean;
  includeCredits: boolean;
  /** Chapter names edited by the creator, by scene id. */
  chapterNames: Record<string, string>;
  updatedAt: number;
}

/** Choices on the publish form, remembered per project. */
export interface PublishSettings {
  /** Library video to upload (normally an export from the Video Editor). */
  assetId: string | null;
  categoryId: string;
  language: string;
  audioLanguage: string;
  privacy: "private" | "unlisted" | "public";
  /** ISO time to go public; the video is uploaded as private until then. */
  scheduleAt: string | null;
  /** YouTube requires an answer; null until the creator chooses. */
  madeForKids: boolean | null;
  syntheticMedia: boolean;
  license: "youtube" | "creativeCommon";
  embeddable: boolean;
  publicStats: boolean;
  notify: boolean;
  setThumbnail: boolean;
  uploadCaptions: boolean;
  playlistId: string | null;
}

export interface YouTubeLink {
  settings: PublishSettings;
  /** Set once YouTube has the whole file. */
  videoId: string | null;
  channelId: string | null;
  channelTitle: string | null;
  uploadedAssetId: string | null;
  uploadedAt: number | null;
  /** An upload in progress; the handle is encrypted by the server and only it can use it. */
  pending: { handle: string; assetId: string; size: number; channelId: string | null; startedAt: number } | null;
  thumbnailSetAt: number | null;
  thumbnailSetAssetId: string | null;
  captionsAt: number | null;
  playlistAdded: string | null;
  metaSyncedAt: number | null;
  /** The metadata last sent to YouTube, to spot later changes. */
  syncedMeta: string | null;
}
