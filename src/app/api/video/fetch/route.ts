import { connection } from "next/server";
import { proxyDownload } from "@/server/media-proxy";
import { guardVideo, videoAdapterFor, videoFail } from "@/server/video";
import { readJson } from "@/server/voice/route-helpers";

export const maxDuration = 300;

/**
 * POST /api/video/fetch { provider, url }
 * Streams a generated video from the provider's own CDN (see proxyDownload).
 * The browser tries the CDN directly first and uses this only as a fallback.
 */
export async function POST(request: Request) {
  await connection();
  const blocked = guardVideo(request, "poll");
  if (blocked) return blocked;
  const parsed = await readJson(request, 4_000);
  if (!parsed.ok) return parsed.response;
  const adapter = videoAdapterFor(parsed.body.provider);
  if (!adapter) return videoFail(400, "bad_request", "That address is not one of this provider's output hosts.");
  return proxyDownload(request, { outputHost: adapter.outputHost, outputHeaders: adapter.outputHeaders }, parsed.body.url, {
    types: /^video\/(mp4|webm|quicktime)$/,
    maxBytes: 300 * 1024 * 1024,
    noun: "video",
    timeoutMs: 240_000,
  });
}
