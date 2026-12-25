/**
 * Image generation contract shared by the browser and the server.
 * Model capabilities come from each provider's API reference (Dec 2026);
 * see docs/ARCHITECTURE.md § Images.
 */

export const IMAGE_PROVIDER_IDS = ["cloudflare", "openai", "fal", "replicate"] as const;
export type ImageProviderId = (typeof IMAGE_PROVIDER_IDS)[number];

export const IMAGE_PROVIDER_NAMES: Record<ImageProviderId, string> = {
  cloudflare: "Cloudflare Workers AI",
  openai: "OpenAI",
  fal: "fal.ai",
  replicate: "Replicate",
};

export const ASPECTS = ["16:9", "9:16", "1:1", "4:3", "3:4"] as const;
export type ImageAspect = (typeof ASPECTS)[number];

export const ASPECT_LABELS: Record<ImageAspect, string> = {
  "16:9": "16:9 · landscape video",
  "9:16": "9:16 · Shorts / vertical",
  "1:1": "1:1 · square",
  "4:3": "4:3",
  "3:4": "3:4",
};

export type ImageQuality = "low" | "medium" | "high";

export interface ImageModel {
  id: string;
  provider: ImageProviderId;
  label: string;
  hint: string;
  /** Provider list price or allowance, as published. */
  cost: string;
  /** Can the output shape be chosen? */
  aspects: boolean;
  seed: boolean;
  /** Images returned by one request. Base64 providers stay at 1 to keep responses small. */
  maxPerRequest: number;
  /** How many input images (references or the image to edit) the model accepts. */
  imageInputs: number;
  /** Kontext-style editors need an input image. */
  imageRequired?: boolean;
  /** Image-to-image with a strength value (how much of the input to keep). */
  strength?: boolean;
  quality?: boolean;
  /** Prompt length the model accepts. */
  maxPrompt: number;
}

export const IMAGE_MODELS: ImageModel[] = [
  {
    id: "@cf/black-forest-labs/flux-1-schnell",
    provider: "cloudflare",
    label: "FLUX.1 schnell",
    hint: "Free tier. Fast drafts; fixed size, no seed.",
    cost: "Free allowance of 10,000 neurons a day — roughly 50–200 images. Then $0.011 per 1,000 neurons on a paid Workers plan.",
    aspects: false,
    seed: false,
    maxPerRequest: 1,
    imageInputs: 0,
    maxPrompt: 2048,
  },
  {
    id: "gpt-image-2.6-flare",
    provider: "openai",
    label: "GPT Image 2.6 Flare",
    hint: "Fast, strong prompt following. Accepts reference images.",
    cost: "Billed per token (image output $30 per 1M tokens); cost grows with size and quality.",
    aspects: true,
    seed: false,
    maxPerRequest: 1,
    imageInputs: 6,
    quality: true,
    maxPrompt: 8000,
  },
  {
    id: "gpt-image-2.6-sunburst",
    provider: "openai",
    label: "GPT Image 2.6 Sunburst",
    hint: "Most detailed. Accepts reference images. Slower.",
    cost: "Billed per token (image output $30 per 1M tokens); cost grows with size and quality.",
    aspects: true,
    seed: false,
    maxPerRequest: 1,
    imageInputs: 6,
    quality: true,
    maxPrompt: 8000,
  },
  {
    id: "fal-ai/flux/schnell",
    provider: "fal",
    label: "FLUX.1 schnell",
    hint: "Very fast and cheap drafts.",
    cost: "$0.003 per megapixel (about $0.003 an image).",
    aspects: true,
    seed: true,
    maxPerRequest: 4,
    imageInputs: 0,
    maxPrompt: 4000,
  },
  {
    id: "fal-ai/flux-2",
    provider: "fal",
    label: "FLUX.2 [dev]",
    hint: "Higher quality, good text in images.",
    cost: "$0.012 per megapixel (about $0.012 an image).",
    aspects: true,
    seed: true,
    maxPerRequest: 4,
    imageInputs: 0,
    maxPrompt: 4000,
  },
  {
    id: "fal-ai/flux/dev",
    provider: "fal",
    label: "FLUX.1 [dev]",
    hint: "Detailed images.",
    cost: "$0.025 per megapixel (about $0.025 an image).",
    aspects: true,
    seed: true,
    maxPerRequest: 4,
    imageInputs: 0,
    maxPrompt: 4000,
  },
  {
    id: "fal-ai/flux-pro/v1.1",
    provider: "fal",
    label: "FLUX1.1 [pro]",
    hint: "Top FLUX quality.",
    cost: "$0.04 per megapixel (about $0.04 an image).",
    aspects: true,
    seed: true,
    maxPerRequest: 4,
    imageInputs: 0,
    maxPrompt: 4000,
  },
  {
    id: "fal-ai/flux-pro/kontext",
    provider: "fal",
    label: "FLUX.1 Kontext [pro]",
    hint: "Edits an image you give it, keeping characters consistent.",
    cost: "$0.04 per image.",
    aspects: true,
    seed: true,
    maxPerRequest: 4,
    imageInputs: 1,
    imageRequired: true,
    maxPrompt: 4000,
  },
  {
    id: "black-forest-labs/flux-schnell",
    provider: "replicate",
    label: "FLUX.1 schnell",
    hint: "Very fast and cheap drafts.",
    cost: "$0.003 per image.",
    aspects: true,
    seed: true,
    maxPerRequest: 4,
    imageInputs: 0,
    maxPrompt: 4000,
  },
  {
    id: "black-forest-labs/flux-dev",
    provider: "replicate",
    label: "FLUX.1 [dev]",
    hint: "Detailed images; optional image-to-image.",
    cost: "$0.025 per image.",
    aspects: true,
    seed: true,
    maxPerRequest: 4,
    imageInputs: 1,
    strength: true,
    maxPrompt: 4000,
  },
  {
    id: "black-forest-labs/flux-1.1-pro",
    provider: "replicate",
    label: "FLUX1.1 [pro]",
    hint: "Top FLUX quality; optional style image.",
    cost: "$0.04 per image.",
    aspects: true,
    seed: true,
    maxPerRequest: 1,
    imageInputs: 1,
    maxPrompt: 4000,
  },
  {
    id: "black-forest-labs/flux-kontext-pro",
    provider: "replicate",
    label: "FLUX.1 Kontext [pro]",
    hint: "Edits an image you give it, keeping characters consistent.",
    cost: "See Replicate's model page for the current price.",
    aspects: true,
    seed: true,
    maxPerRequest: 1,
    imageInputs: 1,
    imageRequired: true,
    maxPrompt: 4000,
  },
];

export function imageModel(id: string): ImageModel | undefined {
  return IMAGE_MODELS.find((m) => m.id === id);
}

export function modelsFor(provider: ImageProviderId): ImageModel[] {
  return IMAGE_MODELS.filter((m) => m.provider === provider);
}

/** Largest data URL accepted per input image (they are downscaled in the browser first). */
export const MAX_INPUT_IMAGE_CHARS = 700_000;
export const MAX_NEGATIVE_CHARS = 600;

export interface ImageRequest {
  provider: ImageProviderId;
  model: string;
  prompt: string;
  negative?: string;
  aspect: ImageAspect;
  /** Images to return from this request (≤ model.maxPerRequest). */
  count: number;
  seed?: number;
  quality?: ImageQuality;
  /** data: URLs (JPEG/PNG/WebP). */
  images?: string[];
  /** 0–1: how much the result may change the input image (image-to-image). */
  strength?: number;
}

export type ImageOutput = { data: string; mime: string } | { url: string };

export type GenerateResponse =
  | { status: "done"; images: ImageOutput[]; seed: number | null }
  | { status: "pending"; job: string };

export type ImageErrorCode =
  | "not_configured"
  | "auth"
  | "credits"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "bad_request"
  | "content_policy"
  | "unreachable"
  | "provider_error"
  | "expired"
  | "network"
  | "aborted";

export interface ImageErrorBody {
  code: ImageErrorCode;
  message: string;
}

/** Prompt sent to the provider. None of these models take a negative prompt, so it is appended as text. */
export function finalPrompt(prompt: string, negative?: string): string {
  const p = prompt.trim();
  const n = negative?.trim();
  return n ? `${p}\n\nAvoid: ${n}` : p;
}
