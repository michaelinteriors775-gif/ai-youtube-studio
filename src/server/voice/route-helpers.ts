import "server-only";

import { checkRateLimit, declaresTooLarge, isSameOrigin } from "@/server/guard";

export function voiceFail(status: number, code: string, message: string) {
  return Response.json({ code, message }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Same-origin + per-IP limit for voice routes. Returns an error response, or null to continue. */
export function guardVoice(request: Request): Response | null {
  if (!isSameOrigin(request)) return voiceFail(403, "forbidden", "Requests must come from the studio itself.");
  // Narration is generated sentence by sentence, so this limit is higher than the text AI one.
  const limited = checkRateLimit(request, { bucket: "voice", envVar: "VOICE_RATE_LIMIT_PER_MINUTE", fallback: 120 });
  if (limited) return voiceFail(429, "rate_limited", `Too many voice requests. Try again in ${limited} seconds.`);
  return null;
}

export async function readJson(request: Request, maxBytes: number): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: Response }> {
  if (declaresTooLarge(request, maxBytes)) return { ok: false, response: voiceFail(413, "bad_request", "The request is too large.") };
  const raw = await request.text();
  if (raw.length > maxBytes) return { ok: false, response: voiceFail(413, "bad_request", "The request is too large.") };
  try {
    const body = JSON.parse(raw || "{}");
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return { ok: true, body };
  } catch {
    return { ok: false, response: voiceFail(400, "bad_request", "Malformed request.") };
  }
}

/** Same-origin + per-IP limit for sound-effect and music routes. */
export function guardAudio(request: Request): Response | null {
  if (!isSameOrigin(request)) return voiceFail(403, "forbidden", "Requests must come from the studio itself.");
  const limited = checkRateLimit(request, { bucket: "audio", envVar: "AUDIO_RATE_LIMIT_PER_MINUTE", fallback: 20 });
  if (limited) return voiceFail(429, "rate_limited", `Too many sound requests. Try again in ${limited} seconds.`);
  return null;
}

/** Streams provider audio back with its request id. */
export function audioResponse(r: { audio: ArrayBuffer; mime: string; requestId: string | null }): Response {
  const headers = new Headers({ "Content-Type": r.mime, "Cache-Control": "no-store" });
  if (r.requestId) headers.set("X-Request-Id", r.requestId);
  return new Response(r.audio, { headers });
}
