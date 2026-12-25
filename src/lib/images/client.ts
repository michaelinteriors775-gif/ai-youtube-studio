"use client";

import type { GenerateResponse, ImageErrorCode, ImageOutput, ImageProviderId, ImageRequest } from "./protocol";

export class ImageClientError extends Error {
  constructor(
    readonly code: ImageErrorCode,
    message: string,
  ) {
    super(message);
  }
}

async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw new ImageClientError("aborted", "Cancelled.");
    throw new ImageClientError("network", "Could not reach the studio server. Check your connection.");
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
    throw new ImageClientError(code, message);
  }
  return res;
}

export async function generateImages(req: ImageRequest, signal?: AbortSignal): Promise<GenerateResponse> {
  return (await (await post("/api/images/generate", req, signal)).json()) as GenerateResponse;
}

export async function pollImages(provider: ImageProviderId, job: string, signal?: AbortSignal): Promise<GenerateResponse> {
  return (await (await post("/api/images/status", { provider, job }, signal)).json()) as GenerateResponse;
}

export async function cancelImageJob(provider: ImageProviderId, job: string): Promise<void> {
  await post("/api/images/cancel", { provider, job }).catch(() => undefined);
}

/** Turns one output into a Blob: base64 is decoded here; provider URLs go through the studio's download proxy. */
export async function outputBlob(provider: ImageProviderId, out: ImageOutput, signal?: AbortSignal): Promise<Blob> {
  if ("data" in out) {
    const bin = atob(out.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: out.mime });
  }
  const res = await post("/api/images/fetch", { provider, url: out.url }, signal);
  return res.blob();
}

/**
 * Prepares a library image for upload as a model input: scaled so its long edge
 * is at most `maxEdge`, re-encoded as JPEG, returned as a data URL. Keeps
 * requests small (hosting limits, and Replicate's data-URL guidance).
 */
export async function inputDataUrl(blob: Blob, maxEdge = 1024, quality = 0.86): Promise<string> {
  const bmp = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not available.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", quality);
  } finally {
    bmp.close();
  }
}
