import { connection } from "next/server";
import { adapterFor, guardImages, imageFail } from "@/server/images";
import { proxyDownload } from "@/server/media-proxy";
import { readJson } from "@/server/voice/route-helpers";

export const maxDuration = 60;

/**
 * POST /api/images/fetch { provider, url }
 * Downloads a generated image from the provider's own CDN (see proxyDownload).
 */
export async function POST(request: Request) {
  await connection();
  const blocked = guardImages(request, "poll");
  if (blocked) return blocked;
  const parsed = await readJson(request, 4_000);
  if (!parsed.ok) return parsed.response;
  const adapter = adapterFor(parsed.body.provider);
  if (!adapter?.outputHost) return imageFail(400, "bad_request", "That address is not one of this provider's output hosts.");
  return proxyDownload(request, { outputHost: adapter.outputHost, outputHeaders: adapter.outputHeaders }, parsed.body.url, {
    types: /^image\/(jpeg|png|webp)$/,
    maxBytes: 25 * 1024 * 1024,
    noun: "image",
    timeoutMs: 45_000,
  });
}
