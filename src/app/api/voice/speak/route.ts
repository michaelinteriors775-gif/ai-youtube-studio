import { connection } from "next/server";
import { MAX_SPEAK_CHARS, normalizeVoiceSettings, VOICE_MODELS } from "@/lib/voice/protocol";
import { synthesize, VoiceError } from "@/server/voice/elevenlabs";
import { guardVoice, readJson, voiceFail } from "@/server/voice/route-helpers";

export const maxDuration = 60;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * POST /api/voice/speak
 * Body: SpeakRequest. Returns the audio bytes; character cost and request id
 * come back in X-Character-Cost / X-Request-Id. Errors are JSON { code, message }.
 */
export async function POST(request: Request) {
  await connection();
  const blocked = guardVoice(request);
  if (blocked) return blocked;
  const parsed = await readJson(request, 40_000);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body;

  if (b.provider !== "elevenlabs") return voiceFail(400, "bad_request", "Unknown voice provider.");
  const voiceId = str(b.voiceId, 64);
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(voiceId)) return voiceFail(400, "bad_request", "Choose a voice first.");
  const modelId = str(b.modelId, 64);
  if (!VOICE_MODELS.some((m) => m.id === modelId)) return voiceFail(400, "bad_request", "Unknown voice model.");
  const text = typeof b.text === "string" ? b.text.trim() : "";
  if (!text) return voiceFail(400, "bad_request", "There is no text to read.");
  if (text.length > MAX_SPEAK_CHARS) return voiceFail(400, "bad_request", `Text is longer than ${MAX_SPEAK_CHARS.toLocaleString()} characters. Split it into shorter parts.`);
  const seed = typeof b.seed === "number" && Number.isInteger(b.seed) && b.seed >= 0 && b.seed <= 4_294_967_295 ? b.seed : undefined;

  try {
    const result = await synthesize(
      {
        provider: "elevenlabs",
        voiceId,
        modelId,
        text,
        settings: normalizeVoiceSettings(b.settings),
        previousText: str(b.previousText, 1_000) || undefined,
        nextText: str(b.nextText, 1_000) || undefined,
        seed,
      },
      request.signal,
    );
    const headers = new Headers({ "Content-Type": result.mime, "Cache-Control": "no-store" });
    if (result.characterCost !== null) headers.set("X-Character-Cost", String(result.characterCost));
    if (result.requestId) headers.set("X-Request-Id", result.requestId);
    return new Response(result.audio, { headers });
  } catch (e) {
    if (e instanceof VoiceError) return voiceFail(e.status, e.code, e.message);
    console.error("[voice/speak] unexpected error", e);
    return voiceFail(500, "provider_error", "Speech generation failed unexpectedly.");
  }
}
