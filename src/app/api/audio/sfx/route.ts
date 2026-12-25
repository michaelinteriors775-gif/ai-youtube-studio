import { connection } from "next/server";
import { SFX_DURATION_MAX, SFX_DURATION_MIN, SFX_TEXT_MAX } from "@/lib/audio/protocol";
import { soundEffect, VoiceError } from "@/server/voice/elevenlabs";
import { audioResponse, guardAudio, readJson, voiceFail } from "@/server/voice/route-helpers";

export const maxDuration = 60;

/**
 * POST /api/audio/sfx — ElevenLabs sound effect.
 * Body: SfxRequest. Returns MP3 bytes; errors are JSON { code, message }.
 */
export async function POST(request: Request) {
  await connection();
  const blocked = guardAudio(request);
  if (blocked) return blocked;
  const parsed = await readJson(request, 8_000);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body;

  const text = typeof b.text === "string" ? b.text.trim() : "";
  if (!text) return voiceFail(400, "bad_request", "Describe the sound first.");
  if (text.length > SFX_TEXT_MAX) return voiceFail(400, "bad_request", `Keep the description under ${SFX_TEXT_MAX} characters.`);
  let duration: number | null = null;
  if (b.duration !== null && b.duration !== undefined) {
    if (typeof b.duration !== "number" || !Number.isFinite(b.duration) || b.duration < SFX_DURATION_MIN || b.duration > SFX_DURATION_MAX) return voiceFail(400, "bad_request", `Length must be ${SFX_DURATION_MIN}–${SFX_DURATION_MAX} seconds.`);
    duration = Math.round(b.duration * 10) / 10;
  }
  const influence = typeof b.influence === "number" && Number.isFinite(b.influence) ? Math.min(1, Math.max(0, b.influence)) : 0.3;

  try {
    return audioResponse(await soundEffect({ text, duration, loop: b.loop === true, influence }, request.signal));
  } catch (e) {
    if (e instanceof VoiceError) return voiceFail(e.status, e.code, e.message);
    console.error("[audio/sfx] unexpected error", e);
    return voiceFail(500, "provider_error", "Sound generation failed unexpectedly.");
  }
}
