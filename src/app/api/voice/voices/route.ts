import { connection } from "next/server";
import { listVoices, VoiceError } from "@/server/voice/elevenlabs";
import { guardVoice, readJson, voiceFail } from "@/server/voice/route-helpers";

/**
 * POST /api/voice/voices
 * Body: { provider: "elevenlabs", search?, pageToken? } → VoiceListResponse.
 * POST (not GET) so the same-origin check applies.
 */
export async function POST(request: Request) {
  await connection();
  const blocked = guardVoice(request);
  if (blocked) return blocked;
  const parsed = await readJson(request, 4_000);
  if (!parsed.ok) return parsed.response;
  const { provider, search, pageToken } = parsed.body;
  if (provider !== "elevenlabs") return voiceFail(400, "bad_request", "Unknown voice provider.");
  try {
    const list = await listVoices({ search: typeof search === "string" ? search : "", pageToken: typeof pageToken === "string" ? pageToken : null }, request.signal);
    return Response.json(list, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof VoiceError) return voiceFail(e.status, e.code, e.message);
    console.error("[voice/voices] unexpected error", e);
    return voiceFail(500, "provider_error", "Could not load voices.");
  }
}
