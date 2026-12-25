import "server-only";

import { endpoints } from "./config";
import { googleError, YouTubeError } from "./errors";
import { seal, unseal } from "./seal";
import type { AnalyticsReport, Category, ChannelInfo, ChunkResult, LongUploads, Playlist, Privacy, VideoDetail, VideoMeta, VideoPage, VideoSummary } from "@/lib/youtube/protocol";

/** Thin wrappers over the YouTube Data API v3 and YouTube Analytics API v2. */

type Json = Record<string, unknown>;

async function call<T = Json>(token: string, url: string, what: string, init: RequestInit = {}, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(init.headers ?? {}) }, cache: "no-store", signal });
  if (!res.ok) throw await googleError(res, what);
  if (res.status === 204) return {} as T;
  return (await res.json()) as T;
}

const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  return p.toString();
};
const num = (v: unknown) => (v === undefined || v === null || v === "" ? null : Number(v));

/* ---------------------------------------------------------------- channel */

export async function myChannel(token: string, signal?: AbortSignal): Promise<ChannelInfo | null> {
  const j = await call<{ items?: Json[] }>(token, `${endpoints().data}/channels?${qs({ part: "snippet,statistics,contentDetails,status", mine: "true" })}`, "Reading your channel", {}, signal);
  const c = j.items?.[0] as { id: string; snippet?: Json; statistics?: Json; contentDetails?: { relatedPlaylists?: { uploads?: string } }; status?: Json } | undefined;
  if (!c) return null;
  const sn = (c.snippet ?? {}) as { title?: string; customUrl?: string; country?: string; thumbnails?: Record<string, { url?: string }> };
  const st = (c.statistics ?? {}) as { viewCount?: string; subscriberCount?: string; videoCount?: string; hiddenSubscriberCount?: boolean };
  return {
    id: c.id,
    title: sn.title ?? "Untitled channel",
    handle: sn.customUrl ?? null,
    thumbnail: sn.thumbnails?.medium?.url ?? sn.thumbnails?.default?.url ?? null,
    subscribers: st.hiddenSubscriberCount ? null : num(st.subscriberCount),
    views: Number(st.viewCount ?? 0),
    videos: Number(st.videoCount ?? 0),
    longUploads: ((c.status as { longUploadsStatus?: LongUploads } | undefined)?.longUploadsStatus ?? "longUploadsUnspecified") as LongUploads,
    uploadsPlaylist: c.contentDetails?.relatedPlaylists?.uploads ?? null,
    country: sn.country ?? null,
  };
}

/* ----------------------------------------------------------------- videos */

function toSummary(v: Json): VideoSummary {
  const sn = (v.snippet ?? {}) as { title?: string; publishedAt?: string; thumbnails?: Record<string, { url?: string }> };
  const st = (v.status ?? {}) as { privacyStatus?: Privacy; publishAt?: string; uploadStatus?: string; failureReason?: string; rejectionReason?: string };
  const stats = (v.statistics ?? {}) as { viewCount?: string; likeCount?: string; commentCount?: string };
  const pd = (v.processingDetails ?? {}) as { processingStatus?: string };
  const cd = (v.contentDetails ?? {}) as { duration?: string };
  return {
    id: String(v.id),
    title: sn.title ?? "",
    thumbnail: sn.thumbnails?.medium?.url ?? sn.thumbnails?.default?.url ?? null,
    privacy: st.privacyStatus ?? "private",
    publishAt: st.publishAt ?? null,
    publishedAt: st.privacyStatus === "private" ? null : (sn.publishedAt ?? null),
    uploadStatus: st.uploadStatus ?? "uploaded",
    failureReason: st.failureReason ?? null,
    rejectionReason: st.rejectionReason ?? null,
    processing: pd.processingStatus ?? null,
    duration: cd.duration ?? null,
    views: num(stats.viewCount),
    likes: num(stats.likeCount),
    comments: num(stats.commentCount),
  };
}

const VIDEO_PARTS = "snippet,status,statistics,contentDetails,processingDetails";

export async function listVideos(token: string, ids: string[], signal?: AbortSignal): Promise<Json[]> {
  if (!ids.length) return [];
  const j = await call<{ items?: Json[] }>(token, `${endpoints().data}/videos?${qs({ part: VIDEO_PARTS, id: ids.join(","), maxResults: 50 })}`, "Reading videos", {}, signal);
  return j.items ?? [];
}

export async function uploads(token: string, playlistId: string, pageToken: string | null, signal?: AbortSignal): Promise<VideoPage> {
  const j = await call<{ items?: { contentDetails?: { videoId?: string } }[]; nextPageToken?: string; pageInfo?: { totalResults?: number } }>(
    token,
    `${endpoints().data}/playlistItems?${qs({ part: "contentDetails", playlistId, maxResults: 24, pageToken })}`,
    "Listing your uploads",
    {},
    signal,
  );
  const ids = (j.items ?? []).map((i) => i.contentDetails?.videoId).filter((x): x is string => !!x);
  const byId = new Map((await listVideos(token, ids, signal)).map((v) => [String(v.id), v]));
  return { videos: ids.map((id) => byId.get(id)).filter((v): v is Json => !!v).map(toSummary), nextPageToken: j.nextPageToken ?? null, total: j.pageInfo?.totalResults ?? null };
}

export async function video(token: string, id: string, signal?: AbortSignal): Promise<VideoDetail | null> {
  const v = (await listVideos(token, [id], signal))[0];
  if (!v) return null;
  const sn = (v.snippet ?? {}) as { description?: string; tags?: string[]; categoryId?: string };
  const st = (v.status ?? {}) as { madeForKids?: boolean };
  return { ...toSummary(v), description: sn.description ?? "", tags: sn.tags ?? [], categoryId: sn.categoryId ?? "", madeForKids: st.madeForKids ?? null };
}

function resource(m: VideoMeta, id?: string) {
  const status: Json = {
    privacyStatus: m.publishAt ? "private" : m.privacy,
    selfDeclaredMadeForKids: m.madeForKids,
    containsSyntheticMedia: m.syntheticMedia,
    license: m.license,
    // On update, omitting these resets them to false, so they are always sent.
    embeddable: m.embeddable,
    publicStatsViewable: m.publicStats,
  };
  if (m.publishAt) status.publishAt = new Date(m.publishAt).toISOString();
  const snippet: Json = { title: m.title.trim(), description: m.description, tags: m.tags, categoryId: m.categoryId };
  if (m.defaultLanguage) snippet.defaultLanguage = m.defaultLanguage;
  if (m.defaultAudioLanguage) snippet.defaultAudioLanguage = m.defaultAudioLanguage;
  return { ...(id ? { id } : {}), snippet, status };
}

/** Changes title, description, tags, visibility and the rest on an uploaded video. */
export async function updateVideo(token: string, id: string, m: VideoMeta, signal?: AbortSignal): Promise<VideoSummary> {
  const current = await video(token, id, signal);
  if (!current) throw new YouTubeError(404, "videoNotFound", "YouTube can't find that video. It may have been deleted.");
  const body = resource(m, id);
  // publishAt can only be set on a video that has never been published.
  if (current.publishedAt && m.publishAt) delete (body.status as Json).publishAt;
  const j = await call<Json>(token, `${endpoints().data}/videos?${qs({ part: "snippet,status" })}`, "Updating the video", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, signal);
  return { ...current, ...toSummary({ ...j, statistics: undefined, contentDetails: { duration: current.duration } }), views: current.views, likes: current.likes, comments: current.comments };
}

/* ----------------------------------------------------------------- upload */

interface SessionHandle {
  u: string;
  n: number;
  m: string;
}

export async function startUpload(token: string, secret: string, meta: VideoMeta, size: number, mime: string, notify: boolean, origin: string): Promise<string> {
  const url = `${endpoints().upload}/videos?${qs({ uploadType: "resumable", part: "snippet,status", notifySubscribers: notify ? "true" : "false" })}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(size),
      "X-Upload-Content-Type": mime,
      Origin: origin,
    },
    body: JSON.stringify(resource(meta)),
    cache: "no-store",
  });
  if (!res.ok) throw await googleError(res, "Starting the upload");
  const location = res.headers.get("location");
  if (!location) throw new YouTubeError(502, "provider_error", "YouTube didn't return an upload session.");
  return seal({ u: location, n: size, m: mime } satisfies SessionHandle, secret, "upload");
}

function openHandle(handle: string, secret: string): SessionHandle {
  const h = unseal<SessionHandle>(handle, secret, "upload");
  // Only ever send the token to YouTube's own upload endpoint.
  if (!h || !h.u.startsWith(`${endpoints().upload}/videos?`)) throw new YouTubeError(400, "bad_handle", "That upload session isn't valid. Start the upload again.");
  return h;
}

async function sessionResult(res: Response): Promise<ChunkResult> {
  if (res.status === 308) {
    const range = res.headers.get("range");
    const m = range ? /bytes=0-(\d+)/.exec(range) : null;
    return { done: false, next: m ? Number(m[1]) + 1 : 0 };
  }
  if (res.status === 200 || res.status === 201) return { done: true, video: toSummary((await res.json()) as Json) };
  if (res.status === 404 || res.status === 410) throw new YouTubeError(410, "session_expired", "This upload session has expired. Start the upload again.");
  throw await googleError(res, "Uploading");
}

/** Sends one chunk; `start` must equal the next byte YouTube expects. */
export async function sendChunk(token: string, secret: string, handle: string, start: number, bytes: ArrayBuffer, signal?: AbortSignal): Promise<ChunkResult> {
  const h = openHandle(handle, secret);
  const end = start + bytes.byteLength - 1;
  if (start < 0 || end >= h.n || bytes.byteLength === 0) throw new YouTubeError(400, "bad_request", "That part of the file is out of range.");
  const res = await fetch(h.u, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": h.m, "Content-Range": `bytes ${start}-${end}/${h.n}` },
    body: bytes,
    cache: "no-store",
    signal,
  });
  return sessionResult(res);
}

/** Asks YouTube how much of the file it has (to resume). */
export async function uploadProgress(token: string, secret: string, handle: string, signal?: AbortSignal): Promise<ChunkResult> {
  const h = openHandle(handle, secret);
  const res = await fetch(h.u, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Range": `bytes */${h.n}` }, body: new Uint8Array(0), cache: "no-store", signal });
  return sessionResult(res);
}

/* ---------------------------------------------------- thumbnails, captions */

export async function setThumbnail(token: string, videoId: string, image: ArrayBuffer, mime: string, signal?: AbortSignal): Promise<string | null> {
  const j = await call<{ items?: { default?: { url?: string }; medium?: { url?: string } }[] }>(
    token,
    `${endpoints().upload}/thumbnails/set?${qs({ videoId, uploadType: "media" })}`,
    "Setting the thumbnail",
    { method: "POST", headers: { "Content-Type": mime }, body: image },
    signal,
  );
  return j.items?.[0]?.medium?.url ?? j.items?.[0]?.default?.url ?? null;
}

export async function insertCaptions(token: string, videoId: string, language: string, name: string, srt: string, signal?: AbortSignal): Promise<string> {
  const boundary = `kiln${crypto.randomUUID().replace(/-/g, "")}`;
  const meta = JSON.stringify({ snippet: { videoId, language, name, isDraft: false } });
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n${srt}\r\n--${boundary}--`;
  const j = await call<{ id?: string }>(token, `${endpoints().upload}/captions?${qs({ uploadType: "multipart", part: "snippet" })}`, "Uploading captions", { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body }, signal);
  return j.id ?? "";
}

/* --------------------------------------------------- categories, playlists */

export async function categories(token: string, region: string, hl: string, signal?: AbortSignal): Promise<Category[]> {
  const j = await call<{ items?: { id: string; snippet?: { title?: string; assignable?: boolean } }[] }>(token, `${endpoints().data}/videoCategories?${qs({ part: "snippet", regionCode: region, hl })}`, "Listing categories", {}, signal);
  return (j.items ?? []).filter((c) => c.snippet?.assignable).map((c) => ({ id: c.id, title: c.snippet?.title ?? c.id }));
}

export async function playlists(token: string, signal?: AbortSignal): Promise<Playlist[]> {
  const out: Playlist[] = [];
  let pageToken: string | undefined;
  for (let i = 0; i < 4; i++) {
    const j = await call<{ items?: { id: string; snippet?: { title?: string }; status?: { privacyStatus?: Privacy }; contentDetails?: { itemCount?: number } }[]; nextPageToken?: string }>(
      token,
      `${endpoints().data}/playlists?${qs({ part: "snippet,status,contentDetails", mine: "true", maxResults: 50, pageToken })}`,
      "Listing playlists",
      {},
      signal,
    );
    for (const p of j.items ?? []) out.push({ id: p.id, title: p.snippet?.title ?? "Untitled", privacy: p.status?.privacyStatus ?? "public", count: p.contentDetails?.itemCount ?? 0 });
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  return out;
}

export async function addToPlaylist(token: string, playlistId: string, videoId: string, signal?: AbortSignal): Promise<void> {
  await call(token, `${endpoints().data}/playlistItems?${qs({ part: "snippet" })}`, "Adding to the playlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } } }) }, signal);
}

/* -------------------------------------------------------------- analytics */

type Table = { columnHeaders?: { name: string }[]; rows?: (string | number)[][] };

function rowsOf(t: Table): Record<string, number | string>[] {
  const names = (t.columnHeaders ?? []).map((h) => h.name);
  return (t.rows ?? []).map((r) => Object.fromEntries(names.map((n, i) => [n, r[i]])));
}

export async function analytics(token: string, start: string, end: string, videoId: string | null, signal?: AbortSignal): Promise<AnalyticsReport> {
  const base = endpoints().analytics;
  const filters = videoId ? `video==${videoId}` : undefined;
  const q = (o: Record<string, string | number | undefined>) => call<Table>(token, `${base}/reports?${qs({ ids: "channel==MINE", startDate: start, endDate: end, ...o })}`, "Reading analytics", {}, signal);
  const [totalsT, dailyT, topT] = await Promise.all([
    q({ metrics: "views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost,likes,comments,shares", filters }),
    q({ metrics: "views,estimatedMinutesWatched,subscribersGained", dimensions: "day", sort: "day", filters }),
    videoId ? Promise.resolve({} as Table) : q({ metrics: "views,estimatedMinutesWatched,averageViewDuration", dimensions: "video", sort: "-views", maxResults: 10 }),
  ]);
  const t = rowsOf(totalsT)[0] ?? {};
  const n = (k: string, r: Record<string, number | string> = t) => Number(r[k] ?? 0);
  const topRows = rowsOf(topT);
  const titles = new Map((await listVideos(token, topRows.map((r) => String(r.video)), signal)).map((v) => [String(v.id), ((v.snippet ?? {}) as { title?: string }).title ?? ""]));
  return {
    start,
    end,
    totals: { views: n("views"), minutes: n("estimatedMinutesWatched"), avgDuration: n("averageViewDuration"), subscribersGained: n("subscribersGained"), subscribersLost: n("subscribersLost"), likes: n("likes"), comments: n("comments"), shares: n("shares") },
    daily: rowsOf(dailyT).map((r) => ({ date: String(r.day), views: n("views", r), minutes: n("estimatedMinutesWatched", r), subscribers: n("subscribersGained", r) })),
    top: topRows.map((r) => ({ id: String(r.video), title: titles.get(String(r.video)) || "(video not found)", views: n("views", r), minutes: n("estimatedMinutesWatched", r), avgDuration: n("averageViewDuration", r) })),
  };
}
