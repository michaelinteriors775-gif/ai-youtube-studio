import "server-only";

import { voiceModel, type SpeakRequest, type VoiceErrorCode, type VoiceListResponse, type VoiceSummary } from "@/lib/voice/protocol";

/** User-facing error; the message never contains secrets. */
export class VoiceError extends Error {
  constructor(
    readonly code: VoiceErrorCode,
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

const NAME = "ElevenLabs";

function config(env: NodeJS.ProcessEnv) {
  const key = env.ELEVENLABS_API_KEY?.trim();
  if (!key) throw new VoiceError("not_configured", "ElevenLabs is not configured on the server. Add ELEVENLABS_API_KEY in Settings → Integrations.", 503);
  // Optional: a regional host such as https://api.eu.residency.elevenlabs.io
  const base = (env.ELEVENLABS_BASE_URL?.trim() || "https://api.elevenlabs.io").replace(/\/+$/, "");
  return { key, base };
}

export function elevenLabsConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!env.ELEVENLABS_API_KEY?.trim();
}

/** Maps an ElevenLabs error response ({ detail: { code, message } }) to a VoiceError. */
async function toError(res: Response): Promise<VoiceError> {
  let code = "";
  let message = "";
  try {
    const body = (await res.json()) as { detail?: { code?: string; message?: string; status?: string } | string | { msg?: string }[] };
    if (Array.isArray(body.detail)) {
      message = body.detail.map((d) => d?.msg).filter(Boolean).join("; ");
    } else if (body.detail && typeof body.detail === "object") {
      code = body.detail.code ?? body.detail.status ?? "";
      message = body.detail.message ?? "";
    } else if (typeof body.detail === "string") {
      message = body.detail;
    }
  } catch {
    /* not JSON */
  }
  const detail = message ? ` ${message.slice(0, 240)}` : "";
  switch (res.status) {
    case 401:
      return new VoiceError("auth", `${NAME} rejected the API key. Check ELEVENLABS_API_KEY.`, 502);
    case 402:
      return new VoiceError("credits", `Your ${NAME} account does not have enough credits left for this. Check your plan or wait for the monthly reset.`, 402);
    case 403:
      return new VoiceError("forbidden", code === "voice_access_denied" ? `This voice is not available to your ${NAME} account.` : code === "model_access_denied" || code === "subscription_required" ? `Your ${NAME} plan does not include this model or feature.` : `${NAME} refused the request.${detail}`, 403);
    case 404:
      return new VoiceError("not_found", code === "model_not_found" ? `${NAME} does not recognise this model.` : `${NAME} could not find this voice. It may have been removed from your library.`, 404);
    case 429:
      return new VoiceError("rate_limited", code === "concurrent_limit_exceeded" ? `Too many ${NAME} requests at once for your plan. Retrying with fewer at a time usually works.` : `${NAME} is rate limiting requests. Try again shortly.`, 429);
    default:
      if (res.status >= 400 && res.status < 500) {
        if (code === "text_too_long") return new VoiceError("bad_request", "This text is too long for the selected model.", 400);
        return new VoiceError("bad_request", `${NAME} rejected the request.${detail}`, 400);
      }
      return new VoiceError("provider_error", `${NAME} returned an error (HTTP ${res.status}). Try again in a minute.`, 502);
  }
}

async function call(url: string, init: RequestInit): Promise<Response> {
  try {
    const res = await fetch(url, { ...init, cache: "no-store" });
    if (!res.ok) throw await toError(res);
    return res;
  } catch (e) {
    if (e instanceof VoiceError) throw e;
    if (e instanceof Error && e.name === "AbortError") throw new VoiceError("aborted", "Cancelled.", 499);
    throw new VoiceError("unreachable", `Could not reach ${NAME}. Check the server's internet connection.`, 502);
  }
}

interface RawVoice {
  voice_id: string;
  name?: string;
  category?: string;
  description?: string | null;
  preview_url?: string | null;
  labels?: Record<string, string> | null;
  verified_languages?: { language?: string; accent?: string | null }[] | null;
}

function summarize(v: RawVoice): VoiceSummary {
  const labels = v.labels ?? {};
  const pretty = (s: string | undefined) => (s ?? "").replace(/[_-]+/g, " ").trim();
  const languages = [...new Set((v.verified_languages ?? []).map((l) => l.language).filter((l): l is string => !!l))];
  return {
    id: v.voice_id,
    name: v.name?.trim() || "Unnamed voice",
    category: v.category ?? "",
    gender: pretty(labels.gender),
    age: pretty(labels.age),
    accent: pretty(labels.accent),
    language: pretty(labels.language) || languages[0] || "",
    useCase: pretty(labels.use_case ?? labels["use case"]),
    description: (v.description ?? labels.description ?? "").trim(),
    previewUrl: v.preview_url && /^https:\/\//.test(v.preview_url) ? v.preview_url : null,
    languages,
  };
}

export async function listVoices(opts: { search?: string; pageToken?: string | null }, signal: AbortSignal, env: NodeJS.ProcessEnv = process.env): Promise<VoiceListResponse> {
  const { key, base } = config(env);
  const q = new URLSearchParams({ page_size: "100", sort: "name", sort_direction: "asc" });
  if (opts.search?.trim()) q.set("search", opts.search.trim().slice(0, 100));
  if (opts.pageToken) q.set("next_page_token", opts.pageToken);
  const res = await call(`${base}/v2/voices?${q}`, { headers: { "xi-api-key": key }, signal });
  const body = (await res.json()) as { voices?: RawVoice[]; next_page_token?: string | null; has_more?: boolean; total_count?: number };
  const voices = (body.voices ?? []).filter((v) => typeof v.voice_id === "string").map(summarize);
  return { voices, nextPageToken: body.has_more ? (body.next_page_token ?? null) : null, total: body.total_count ?? voices.length };
}

export interface SpeakResult {
  audio: ArrayBuffer;
  mime: string;
  characterCost: number | null;
  requestId: string | null;
}

export async function synthesize(req: SpeakRequest, signal: AbortSignal, env: NodeJS.ProcessEnv = process.env): Promise<SpeakResult> {
  const { key, base } = config(env);
  const model = voiceModel(req.modelId);
  const body: Record<string, unknown> = {
    text: req.text,
    model_id: model.id,
    voice_settings: {
      stability: req.settings.stability,
      similarity_boost: req.settings.similarity,
      style: req.settings.style,
      use_speaker_boost: req.settings.speakerBoost,
      speed: req.settings.speed,
    },
  };
  // Neighbouring sentences keep intonation consistent when audio is made sentence by sentence.
  if (model.continuity) {
    if (req.previousText) body.previous_text = req.previousText;
    if (req.nextText) body.next_text = req.nextText;
  }
  // Flash models do not expand numbers and dates unless asked to.
  if (model.id.startsWith("eleven_flash")) body.apply_text_normalization = "on";
  if (typeof req.seed === "number") body.seed = req.seed;

  const res = await call(`${base}/v1/text-to-speech/${encodeURIComponent(req.voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify(body),
    signal,
  });
  const audio = await res.arrayBuffer();
  if (audio.byteLength < 64) throw new VoiceError("provider_error", `${NAME} returned no audio.`, 502);
  const cost = Number(res.headers.get("character-cost"));
  return {
    audio,
    mime: res.headers.get("content-type")?.split(";")[0] || "audio/mpeg",
    characterCost: Number.isFinite(cost) && res.headers.has("character-cost") ? cost : null,
    requestId: res.headers.get("request-id"),
  };
}

/* ------------------------- Sound effects and music (Phase 7) ------------------------- */

export interface AudioResult {
  audio: ArrayBuffer;
  mime: string;
  requestId: string | null;
}

async function audioFrom(res: Response): Promise<AudioResult> {
  const audio = await res.arrayBuffer();
  if (audio.byteLength < 64) throw new VoiceError("provider_error", `${NAME} returned no audio.`, 502);
  return { audio, mime: res.headers.get("content-type")?.split(";")[0] || "audio/mpeg", requestId: res.headers.get("request-id") };
}

export const SFX_MODEL = "eleven_text_to_sound_v3";
export const MUSIC_MODEL = "music_v2_5";

/** POST /v1/sound-generation — a sound effect from a description. */
export async function soundEffect(req: { text: string; duration: number | null; loop: boolean; influence: number }, signal: AbortSignal, env: NodeJS.ProcessEnv = process.env): Promise<AudioResult> {
  const { key, base } = config(env);
  const body: Record<string, unknown> = { text: req.text, model_id: SFX_MODEL, prompt_influence: req.influence, loop: req.loop };
  if (req.duration !== null) body.duration_seconds = req.duration;
  const res = await call(`${base}/v1/sound-generation?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify(body),
    signal,
  });
  return audioFrom(res);
}

/** POST /v1/music — a piece of music from a prompt (paid ElevenLabs plans). */
export async function composeMusic(req: { prompt: string; lengthMs: number; instrumental: boolean }, signal: AbortSignal, env: NodeJS.ProcessEnv = process.env): Promise<AudioResult> {
  const { key, base } = config(env);
  const res = await call(`${base}/v1/music?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({ prompt: req.prompt, music_length_ms: req.lengthMs, model_id: MUSIC_MODEL, force_instrumental: req.instrumental }),
    signal,
  });
  return audioFrom(res);
}
