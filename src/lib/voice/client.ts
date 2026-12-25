"use client";

import type { SpeakRequest, VoiceErrorCode, VoiceListResponse } from "./protocol";

export class VoiceClientError extends Error {
  constructor(
    readonly code: VoiceErrorCode,
    message: string,
  ) {
    super(message);
  }
}

async function errorFrom(res: Response): Promise<VoiceClientError> {
  try {
    const body = (await res.json()) as { code?: VoiceErrorCode; message?: string };
    return new VoiceClientError(body.code ?? "provider_error", body.message ?? `Request failed (HTTP ${res.status}).`);
  } catch {
    return new VoiceClientError("provider_error", `Request failed (HTTP ${res.status}).`);
  }
}

async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw new VoiceClientError("aborted", "Cancelled.");
    throw new VoiceClientError("network", "Could not reach the studio server. Check your connection.");
  }
  if (!res.ok) throw await errorFrom(res);
  return res;
}

export async function fetchVoices(opts: { search?: string; pageToken?: string | null }, signal?: AbortSignal): Promise<VoiceListResponse> {
  const res = await post("/api/voice/voices", { provider: "elevenlabs", ...opts }, signal);
  return (await res.json()) as VoiceListResponse;
}

export interface SpeakResult {
  blob: Blob;
  characterCost: number | null;
  requestId: string | null;
}

export async function speak(req: SpeakRequest, signal?: AbortSignal): Promise<SpeakResult> {
  const res = await post("/api/voice/speak", req, signal);
  let blob: Blob;
  try {
    blob = await res.blob();
  } catch {
    throw new VoiceClientError(signal?.aborted ? "aborted" : "network", signal?.aborted ? "Cancelled." : "The audio download was interrupted.");
  }
  const cost = res.headers.get("x-character-cost");
  return { blob, characterCost: cost !== null && cost !== "" && Number.isFinite(Number(cost)) ? Number(cost) : null, requestId: res.headers.get("x-request-id") };
}
