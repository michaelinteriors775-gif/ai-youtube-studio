/**
 * Shared types for text-to-speech, used by the browser and the server.
 * Only ElevenLabs is wired up: OpenAI's Speech API models retire on
 * 2027-01-06, so they are deliberately not offered.
 */

export const VOICE_PROVIDER_IDS = ["elevenlabs"] as const;
export type VoiceProviderId = (typeof VOICE_PROVIDER_IDS)[number];

export interface VoiceModel {
  id: string;
  label: string;
  hint: string;
  /** Characters accepted in one request. */
  maxChars: number;
  /** Whether previous_text / next_text continuity is sent. */
  continuity: boolean;
}

export const VOICE_MODELS: VoiceModel[] = [
  { id: "eleven_multilingual_v2", label: "Multilingual v2", hint: "Most consistent long-form narration, 29 languages.", maxChars: 10_000, continuity: true },
  { id: "eleven_flash_v2_5", label: "Flash v2.5", hint: "Fast and lower cost per character, 32 languages.", maxChars: 40_000, continuity: true },
  { id: "eleven_v4", label: "Eleven v4", hint: "Newest, most expressive model.", maxChars: 100_000, continuity: false },
  { id: "eleven_v3", label: "Eleven v3", hint: "Expressive, supports audio tags like [whispers].", maxChars: 5_000, continuity: false },
];

export const DEFAULT_VOICE_MODEL = "eleven_multilingual_v2";

export function voiceModel(id: string): VoiceModel {
  return VOICE_MODELS.find((m) => m.id === id) ?? VOICE_MODELS[0];
}

export interface VoiceSettings {
  /** 0–1. Lower is more expressive, higher is steadier. */
  stability: number;
  /** 0–1. How closely to match the original voice. */
  similarity: number;
  /** 0–1. Style exaggeration (adds latency and can reduce stability). */
  style: number;
  /** 0.7–1.2. */
  speed: number;
  speakerBoost: boolean;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = { stability: 0.5, similarity: 0.75, style: 0, speed: 1, speakerBoost: true };

export const SPEED_RANGE = { min: 0.7, max: 1.2 } as const;

const clamp = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
};

export function normalizeVoiceSettings(raw: unknown): VoiceSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<VoiceSettings>;
  return {
    stability: clamp(r.stability, 0, 1, DEFAULT_VOICE_SETTINGS.stability),
    similarity: clamp(r.similarity, 0, 1, DEFAULT_VOICE_SETTINGS.similarity),
    style: clamp(r.style, 0, 1, DEFAULT_VOICE_SETTINGS.style),
    speed: clamp(r.speed, SPEED_RANGE.min, SPEED_RANGE.max, DEFAULT_VOICE_SETTINGS.speed),
    speakerBoost: typeof r.speakerBoost === "boolean" ? r.speakerBoost : DEFAULT_VOICE_SETTINGS.speakerBoost,
  };
}

/** A voice as listed by a provider, reduced to what the studio shows. */
export interface VoiceSummary {
  id: string;
  name: string;
  category: string;
  gender: string;
  age: string;
  accent: string;
  language: string;
  useCase: string;
  description: string;
  previewUrl: string | null;
  languages: string[];
}

export interface VoiceListResponse {
  voices: VoiceSummary[];
  nextPageToken: string | null;
  total: number;
}

export interface SpeakRequest {
  provider: VoiceProviderId;
  voiceId: string;
  modelId: string;
  text: string;
  settings: VoiceSettings;
  previousText?: string;
  nextText?: string;
  seed?: number;
}

/** Longest text the studio sends in one request (well under every model's limit). */
export const MAX_SPEAK_CHARS = 5_000;

export type VoiceErrorCode =
  | "not_configured"
  | "auth"
  | "credits"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "bad_request"
  | "unreachable"
  | "provider_error"
  | "network"
  | "aborted";
