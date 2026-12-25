import "server-only";

import { IMAGE_PROVIDER_IDS, type ImageProviderId } from "@/lib/images/protocol";
import { checkRateLimit, isSameOrigin } from "@/server/guard";
import { cloudflare } from "./cloudflare";
import type { ImageAdapter } from "./common";
import { fal } from "./fal";
import { openai } from "./openai";
import { replicate } from "./replicate";

export { ImageError } from "./common";

export const ADAPTERS: Record<ImageProviderId, ImageAdapter> = { cloudflare, openai, fal, replicate };

export function adapterFor(id: unknown): ImageAdapter | null {
  return typeof id === "string" && (IMAGE_PROVIDER_IDS as readonly string[]).includes(id) ? ADAPTERS[id as ImageProviderId] : null;
}

export function imageFail(status: number, code: string, message: string) {
  return Response.json({ code, message }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Same-origin + per-IP limit. Polling is cheap, so it has its own, higher bucket. */
export function guardImages(request: Request, kind: "generate" | "poll" = "generate"): Response | null {
  if (!isSameOrigin(request)) return imageFail(403, "forbidden", "Requests must come from the studio itself.");
  const limited =
    kind === "generate"
      ? checkRateLimit(request, { bucket: "images", envVar: "IMAGE_RATE_LIMIT_PER_MINUTE", fallback: 60 })
      : checkRateLimit(request, { bucket: "images-poll", envVar: "IMAGE_POLL_RATE_LIMIT_PER_MINUTE", fallback: 600 });
  if (limited) return imageFail(429, "rate_limited", `Too many image requests. Try again in ${limited} seconds.`);
  return null;
}
