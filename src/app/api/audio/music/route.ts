import { connection } from "next/server";
import { MUSIC_PROMPT_MAX, MUSIC_SECONDS_MAX, MUSIC_SECONDS_MIN } from "@/lib/audio/protocol";
import { composeMusic, VoiceError } from "@/server/voice/elevenlabs";
import { audioResponse, guardAudio, readJson, voiceFail } from "@/server/voice/route-helpers";

// Music takes a while to compose; plans without long functions stop at their own limit.
export const maxDuration = 300;

/**
 * POST /api/audio/music — ElevenLabs music (paid ElevenLabs plans).
 * Body: MusicRequest. Returns MP3 bytes; errors are JSON { code, message }.
 */
export async function POST(request: Request) {
  await connection();
  const blocked = guardAudio(request);
  if (blocked) return blocked;
  const parsed = await readJson(request, 12_000);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body;

  const prompt = typeof b.prompt === "string" ? b.prompt.trim() : "";
  if (!prompt) return voiceFail(400, "bad_request", "Describe the music first.");
  if (prompt.length > MUSIC_PROMPT_MAX) return voiceFail(400, "bad_request", `Keep the description under ${MUSIC_PROMPT_MAX} characters.`);
  const seconds = typeof b.seconds === "number" && Number.isFinite(b.seconds) ? Math.round(b.seconds) : NaN;
  if (!(seconds >= MUSIC_SECONDS_MIN && seconds <= MUSIC_SECONDS_MAX)) return voiceFail(400, "bad_request", `Length must be ${MUSIC_SECONDS_MIN}–${MUSIC_SECONDS_MAX} seconds.`);

  try {
    return audioResponse(await composeMusic({ prompt, lengthMs: seconds * 1000, instrumental: b.instrumental !== false }, request.signal));
  } catch (e) {
    if (e instanceof VoiceError) return voiceFail(e.status, e.code, e.message);
    console.error("[audio/music] unexpected error", e);
    return voiceFail(500, "provider_error", "Music generation failed unexpectedly.");
  }
}
