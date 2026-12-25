/**
 * Video generation: shared between the browser and the server.
 * Model facts come from the providers' API pages (checked 2026-12-20); see docs/ARCHITECTURE.md §11.
 */

export const VIDEO_PROVIDER_IDS = ["fal", "replicate"] as const;
export type VideoProviderId = (typeof VIDEO_PROVIDER_IDS)[number];
export const VIDEO_PROVIDER_NAMES: Record<VideoProviderId, string> = { fal: "fal.ai", replicate: "Replicate" };

export const VIDEO_ASPECTS = ["16:9", "9:16", "1:1"] as const;
export type VideoAspect = (typeof VIDEO_ASPECTS)[number];

export interface VideoModel {
  id: string;
  provider: VideoProviderId;
  label: string;
  hint: string;
  /** Allowed clip lengths in seconds, in the order shown. */
  durations: number[];
  defaultDuration: number;
  /** Resolution values exactly as the provider expects them. */
  resolutions: string[];
  defaultResolution: string;
  /** Aspect ratios the model can be asked for; null = follows the start image. */
  aspects: VideoAspect[] | null;
  /** The model can add generated sound (charged extra where noted). */
  audio: boolean;
  seed: boolean;
  negative: boolean;
  /** Needs a start image (false = can also work from text alone). */
  imageRequired: boolean;
  maxPrompt: number;
  /** Documented price in USD per second of output, or null when the provider doesn't publish one. */
  pricePerSecond: (resolution: string, audio: boolean) => number | null;
  /** Plain-language price line shown next to the model. */
  cost: string;
}

export const VIDEO_MODELS: VideoModel[] = [
  {
    id: "alibaba/wan-3.0/image-to-video",
    provider: "fal",
    label: "Wan 3.0",
    hint: "Good value. 2–30 s, up to 1080p, optional generated sound.",
    durations: [3, 5, 8, 10, 15],
    defaultDuration: 5,
    resolutions: ["480p", "720p", "1080p"],
    defaultResolution: "720p",
    aspects: ["16:9", "9:16", "1:1"],
    audio: true,
    seed: true,
    negative: false,
    imageRequired: true,
    maxPrompt: 2_000,
    pricePerSecond: (r) => ({ "480p": 0.05, "720p": 0.1, "1080p": 0.2 })[r] ?? null,
    cost: "$0.05/s at 480p, $0.10/s at 720p, $0.20/s at 1080p.",
  },
  {
    id: "minimax/h3-max/image-to-video",
    provider: "fal",
    label: "MiniMax H3 Max",
    hint: "Works from a start image or from text alone. Shape follows the image.",
    durations: [3, 5, 8, 10, 15],
    defaultDuration: 5,
    resolutions: ["480P", "768P", "1080P"],
    defaultResolution: "768P",
    aspects: null,
    audio: false,
    seed: true,
    negative: false,
    imageRequired: false,
    maxPrompt: 5_000,
    pricePerSecond: (r) => ({ "480P": 0.05, "768P": 0.08, "1080P": 0.16 })[r] ?? null,
    cost: "$0.05/s at 480p, $0.08/s at 768p, $0.16/s at 1080p.",
  },
  {
    id: "fal-ai/veo3.1/fast/image-to-video",
    provider: "fal",
    label: "Veo 3.1 Fast",
    hint: "Google Veo. 4, 6 or 8 s; landscape or vertical; optional generated sound.",
    durations: [4, 6, 8],
    defaultDuration: 8,
    resolutions: ["720p", "1080p"],
    defaultResolution: "720p",
    aspects: ["16:9", "9:16"],
    audio: true,
    seed: true,
    negative: true,
    imageRequired: true,
    maxPrompt: 5_000,
    pricePerSecond: (_r, audio) => (audio ? 0.15 : 0.1),
    cost: "$0.10/s, or $0.15/s with sound.",
  },
  {
    id: "fal-ai/kling-video/v3/pro/image-to-video",
    provider: "fal",
    label: "Kling 3 Pro",
    hint: "Strong motion and faces. 3–15 s; shape follows the image; optional sound.",
    durations: [3, 5, 8, 10, 15],
    defaultDuration: 5,
    resolutions: ["1080p"],
    defaultResolution: "1080p",
    aspects: null,
    audio: true,
    seed: false,
    negative: true,
    imageRequired: true,
    maxPrompt: 2_500,
    pricePerSecond: (_r, audio) => (audio ? 0.168 : 0.112),
    cost: "$0.112/s, or $0.168/s with sound (fal's API page; its pricing table shows $0.14/s).",
  },
  {
    id: "wan-video/wan-2.7-i2v",
    provider: "replicate",
    label: "Wan 2.7 (image to video)",
    hint: "2–15 s at 720p or 1080p. Shape follows the image.",
    durations: [3, 5, 8, 10, 15],
    defaultDuration: 5,
    resolutions: ["720p", "1080p"],
    defaultResolution: "720p",
    aspects: null,
    audio: false,
    seed: true,
    negative: true,
    imageRequired: true,
    maxPrompt: 2_000,
    pricePerSecond: () => null,
    cost: "Billed by Replicate per run; the price is on the model's Replicate page.",
  },
];

export const videoModel = (id: string) => VIDEO_MODELS.find((m) => m.id === id);
export const videoModelsFor = (p: VideoProviderId) => VIDEO_MODELS.filter((m) => m.provider === p);

/** Estimated provider charge in USD, or null if the provider publishes no price. */
export function estimateCost(model: VideoModel, seconds: number, resolution: string, audio: boolean): number | null {
  const rate = model.pricePerSecond(resolution, audio && model.audio);
  return rate === null ? null : Math.round(rate * seconds * 100) / 100;
}

export const MAX_VIDEO_INPUT_CHARS = 2_000_000;
export const MAX_VIDEO_NEGATIVE_CHARS = 600;

export interface VideoRequest {
  provider: VideoProviderId;
  model: string;
  prompt: string;
  negative?: string;
  duration: number;
  resolution: string;
  aspect?: VideoAspect;
  audio?: boolean;
  seed?: number | null;
  /** Start image as a JPEG/PNG/WebP data URL. */
  image?: string;
}

export type VideoResponse = { status: "done"; url: string; seed: number | null } | { status: "pending"; job: string };
