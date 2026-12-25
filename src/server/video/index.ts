import "server-only";

import { VIDEO_PROVIDER_IDS, type VideoProviderId } from "@/lib/video/protocol";
import { checkRateLimit, isSameOrigin } from "@/server/guard";
import type { VideoAdapter } from "./common";
import { falVideo } from "./fal";
import { replicateVideo } from "./replicate";

export { ImageError as MediaError } from "@/server/images/common";

export const VIDEO_ADAPTERS: Record<VideoProviderId, VideoAdapter> = { fal: falVideo, replicate: replicateVideo };

export function videoAdapterFor(id: unknown): VideoAdapter | null {
  return typeof id === "string" && (VIDEO_PROVIDER_IDS as readonly string[]).includes(id) ? VIDEO_ADAPTERS[id as VideoProviderId] : null;
}

export function videoFail(status: number, code: string, message: string) {
  return Response.json({ code, message }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Same-origin + per-IP limit. Submitting costs money, so its default limit is low; polling has its own bucket. */
export function guardVideo(request: Request, kind: "generate" | "poll" = "generate"): Response | null {
  if (!isSameOrigin(request)) return videoFail(403, "forbidden", "Requests must come from the studio itself.");
  const limited =
    kind === "generate"
      ? checkRateLimit(request, { bucket: "video", envVar: "VIDEO_RATE_LIMIT_PER_MINUTE", fallback: 20 })
      : checkRateLimit(request, { bucket: "video-poll", envVar: "VIDEO_POLL_RATE_LIMIT_PER_MINUTE", fallback: 600 });
  if (limited) return videoFail(429, "rate_limited", `Too many video requests. Try again in ${limited} seconds.`);
  return null;
}
