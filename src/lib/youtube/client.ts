"use client";

import { CHUNK_BYTES, type AnalyticsReport, type Category, type ChunkResult, type Playlist, type StatusResponse, type VideoDetail, type VideoMeta, type VideoPage, type VideoSummary } from "./protocol";

/** Browser side of the YouTube routes. Every call goes through this studio's server. */

export class YouTubeClientError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
  get retryable() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { cache: "no-store", ...init });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new YouTubeClientError(0, "network", "Couldn't reach the studio server. Check your connection.");
  }
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
    throw new YouTubeClientError(res.status, j?.code ?? "error", j?.message ?? `Request failed (HTTP ${res.status}).`);
  }
  return (await res.json()) as T;
}

const json = (method: string, body: unknown, signal?: AbortSignal): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });

export const yt = {
  status: () => req<StatusResponse>("/api/youtube/status"),
  disconnect: () => req<{ revoked: boolean }>("/api/youtube/disconnect", json("POST", {})),
  videos: (pageToken?: string | null) => req<VideoPage>(`/api/youtube/videos${pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : ""}`),
  video: (id: string) => req<VideoDetail>(`/api/youtube/videos/${encodeURIComponent(id)}`),
  update: (id: string, meta: VideoMeta) => req<VideoSummary>(`/api/youtube/videos/${encodeURIComponent(id)}`, json("PATCH", { meta })),
  categories: (region: string, hl: string) => req<{ categories: Category[] }>(`/api/youtube/categories?region=${encodeURIComponent(region)}&hl=${encodeURIComponent(hl)}`),
  playlists: () => req<{ playlists: Playlist[] }>("/api/youtube/playlists"),
  addToPlaylist: (playlistId: string, videoId: string) => req<{ ok: true }>("/api/youtube/playlists", json("POST", { playlistId, videoId })),
  thumbnail: (videoId: string, image: Blob) => req<{ url: string | null }>(`/api/youtube/thumbnail?videoId=${encodeURIComponent(videoId)}`, { method: "POST", headers: { "Content-Type": image.type }, body: image }),
  captions: (videoId: string, language: string, name: string, srt: string) => req<{ id: string }>("/api/youtube/captions", json("POST", { videoId, language, name, srt })),
  analytics: (days: number, video?: string | null) => req<AnalyticsReport>(`/api/youtube/analytics?days=${days}${video ? `&video=${encodeURIComponent(video)}` : ""}`),
  startUpload: (meta: VideoMeta, size: number, mime: string, notify: boolean) => req<{ handle: string }>("/api/youtube/upload", json("POST", { meta, size, mime, notify })),
  uploadStatus: (handle: string, signal?: AbortSignal) => req<ChunkResult>("/api/youtube/upload/status", json("POST", { handle }, signal)),
};

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), reject(new DOMException("Aborted", "AbortError"))), { once: true });
  });

export interface UploadProgress {
  sent: number;
  total: number;
  /** Bytes per second over the last few chunks. */
  rate: number;
  retrying: string | null;
}

/**
 * Sends the file in 4 MiB chunks, starting wherever YouTube says it left off,
 * so a dropped connection or a reload continues instead of restarting.
 * Network errors and 5xx answers are retried with backoff (up to 6 tries per chunk).
 */
export async function sendFile(handle: string, file: Blob, onProgress: (p: UploadProgress) => void, signal: AbortSignal): Promise<VideoSummary> {
  let state = await withRetry(() => yt.uploadStatus(handle, signal), signal, (m) => onProgress({ sent: 0, total: file.size, rate: 0, retrying: m }));
  const samples: { t: number; bytes: number }[] = [];
  while (!state.done) {
    const start = state.next;
    const chunk = file.slice(start, Math.min(file.size, start + CHUNK_BYTES));
    onProgress({ sent: start, total: file.size, rate: rate(samples), retrying: null });
    const t0 = performance.now();
    state = await withRetry(
      async () => {
        try {
          return await req<ChunkResult>("/api/youtube/upload", { method: "PUT", headers: { "Content-Type": "application/octet-stream", "X-Upload-Handle": handle, "X-Upload-Offset": String(start) }, body: chunk, signal });
        } catch (e) {
          // After a failed chunk, ask YouTube where to continue from.
          if (e instanceof YouTubeClientError && e.retryable) {
            const s = await yt.uploadStatus(handle, signal).catch(() => null);
            if (s && (s.done || s.next !== start)) return s;
          }
          throw e;
        }
      },
      signal,
      (m) => onProgress({ sent: start, total: file.size, rate: 0, retrying: m }),
    );
    samples.push({ t: performance.now() - t0, bytes: chunk.size });
    if (samples.length > 5) samples.shift();
  }
  onProgress({ sent: file.size, total: file.size, rate: rate(samples), retrying: null });
  return state.video;
}

function rate(samples: { t: number; bytes: number }[]) {
  const t = samples.reduce((a, s) => a + s.t, 0);
  return t > 0 ? (samples.reduce((a, s) => a + s.bytes, 0) / t) * 1000 : 0;
}

async function withRetry<T>(fn: () => Promise<T>, signal: AbortSignal, onRetry: (message: string) => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof YouTubeClientError) || !e.retryable || attempt >= 5) throw e;
      const wait = Math.min(30_000, 1000 * 2 ** attempt) + Math.random() * 500;
      onRetry(`${e.message} Retrying in ${Math.round(wait / 1000)} s…`);
      await sleep(wait, signal);
    }
  }
}
