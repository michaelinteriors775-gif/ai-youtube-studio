import "server-only";

import { checkRateLimit, declaresTooLarge, isSameOrigin } from "@/server/guard";
import { ytFail } from "./errors";

/**
 * Writes must come from the studio's own pages. Reads may arrive without an
 * Origin header (browsers omit it on same-origin GETs), so for them only
 * cross-site fetch metadata is refused.
 */
export function guardYouTube(request: Request): Response | null {
  const write = request.method !== "GET" && request.method !== "HEAD";
  if (write ? !isSameOrigin(request) : request.headers.get("origin") ? !isSameOrigin(request) : ["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) {
    return ytFail(403, "forbidden", "Requests must come from the studio itself.");
  }
  // Uploads send one request per 4 MB, so the limit is generous.
  const limited = checkRateLimit(request, { bucket: "youtube", envVar: "YOUTUBE_RATE_LIMIT_PER_MINUTE", fallback: 300 });
  if (limited) return ytFail(429, "rate_limited", `Too many YouTube requests. Try again in ${limited} seconds.`);
  return null;
}

export async function readBody(request: Request, maxBytes: number): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: Response }> {
  if (declaresTooLarge(request, maxBytes)) return { ok: false, response: ytFail(413, "bad_request", "The request is too large.") };
  const raw = await request.text();
  if (raw.length > maxBytes) return { ok: false, response: ytFail(413, "bad_request", "The request is too large.") };
  try {
    const body = JSON.parse(raw || "{}");
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return { ok: true, body };
  } catch {
    return { ok: false, response: ytFail(400, "bad_request", "Malformed request.") };
  }
}

export const noStore = { "Cache-Control": "no-store" };
export const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;
