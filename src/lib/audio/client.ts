"use client";

import { VoiceClientError } from "@/lib/voice/client";
import type { MusicRequest, SfxRequest } from "./protocol";

async function postAudio(path: string, body: unknown, signal?: AbortSignal): Promise<{ blob: Blob; requestId: string | null }> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw new VoiceClientError("aborted", "Cancelled.");
    throw new VoiceClientError("network", "Could not reach the studio server. Check your connection.");
  }
  if (!res.ok) {
    let message = `Request failed (HTTP ${res.status}).`;
    let code: VoiceClientError["code"] = "provider_error";
    try {
      const j = (await res.json()) as { code?: VoiceClientError["code"]; message?: string };
      message = j.message ?? message;
      code = j.code ?? code;
    } catch {
      if (res.status === 504) message = "The server stopped waiting for the provider (time limit). Try a shorter length.";
    }
    throw new VoiceClientError(code, message);
  }
  try {
    return { blob: await res.blob(), requestId: res.headers.get("x-request-id") };
  } catch {
    throw new VoiceClientError(signal?.aborted ? "aborted" : "network", signal?.aborted ? "Cancelled." : "The audio download was interrupted.");
  }
}

export const generateSfx = (req: SfxRequest, signal?: AbortSignal) => postAudio("/api/audio/sfx", req, signal);
export const generateMusic = (req: MusicRequest, signal?: AbortSignal) => postAudio("/api/audio/music", req, signal);
