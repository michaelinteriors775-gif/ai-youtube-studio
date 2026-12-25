"use client";

import { ImageClientError as MediaClientError } from "@/lib/images/client";
import type { ImageErrorCode } from "@/lib/images/protocol";
import type { VideoProviderId, VideoRequest, VideoResponse } from "./protocol";

export { MediaClientError };

async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw new MediaClientError("aborted", "Cancelled.");
    throw new MediaClientError("network", "Could not reach the studio server. Check your connection.");
  }
  if (!res.ok) {
    let code: ImageErrorCode = "provider_error";
    let message = `Request failed (HTTP ${res.status}).`;
    try {
      const b = (await res.json()) as { code?: ImageErrorCode; message?: string };
      code = b.code ?? code;
      message = b.message ?? message;
    } catch {
      /* not JSON */
    }
    throw new MediaClientError(code, message);
  }
  return res;
}

export async function submitVideo(req: VideoRequest, signal?: AbortSignal): Promise<VideoResponse> {
  return (await (await post("/api/video/generate", req, signal)).json()) as VideoResponse;
}

export async function pollVideo(provider: VideoProviderId, job: string, signal?: AbortSignal): Promise<VideoResponse> {
  return (await (await post("/api/video/status", { provider, job }, signal)).json()) as VideoResponse;
}

export async function cancelVideoJob(provider: VideoProviderId, job: string): Promise<void> {
  await post("/api/video/cancel", { provider, job }).catch(() => undefined);
}

/** Public CDNs a finished video may come from; anything else goes through the studio's proxy only. */
const DIRECT = /(^|\.)fal\.media$/;

/**
 * Downloads a finished video. fal's CDN is public, so the browser tries it
 * directly (no server hop, no hosting response-size limit) and falls back to the
 * studio's proxy, which is also the only route for Replicate (needs the token).
 */
export async function downloadVideo(provider: VideoProviderId, url: string, signal?: AbortSignal): Promise<Blob> {
  let host = "";
  try {
    const u = new URL(url);
    host = u.protocol === "https:" ? u.hostname : "";
  } catch {
    throw new MediaClientError("provider_error", "The provider returned an invalid video address.");
  }
  if (DIRECT.test(host)) {
    try {
      const res = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
      const type = res.headers.get("content-type") ?? "";
      if (res.ok && type.startsWith("video/")) return await res.blob();
      if (res.status === 404 || res.status === 410) throw new MediaClientError("expired", "The provider has already deleted this video.");
    } catch (e) {
      if (e instanceof MediaClientError) throw e;
      if (e instanceof DOMException && e.name === "AbortError") throw new MediaClientError("aborted", "Cancelled.");
      /* CORS or network: fall back to the proxy */
    }
  }
  return (await post("/api/video/fetch", { provider, url }, signal)).blob();
}
