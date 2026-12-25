import type { PublishSettings, YouTubeLink } from "@/lib/types";

export function defaultPublishSettings(): PublishSettings {
  return {
    assetId: null,
    categoryId: "22",
    language: "en",
    audioLanguage: "en",
    privacy: "private",
    scheduleAt: null,
    madeForKids: null,
    syntheticMedia: false,
    license: "youtube",
    embeddable: true,
    publicStats: true,
    notify: true,
    setThumbnail: true,
    uploadCaptions: false,
    playlistId: null,
  };
}

export function emptyLink(): YouTubeLink {
  return { settings: defaultPublishSettings(), videoId: null, channelId: null, channelTitle: null, uploadedAssetId: null, uploadedAt: null, pending: null, thumbnailSetAt: null, thumbnailSetAssetId: null, captionsAt: null, playlistAdded: null, metaSyncedAt: null, syncedMeta: null };
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const numOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function normalizeYouTube(raw: unknown): YouTubeLink | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const d = defaultPublishSettings();
  const s = (r.settings && typeof r.settings === "object" ? r.settings : {}) as Record<string, unknown>;
  const settings: PublishSettings = {
    assetId: str(s.assetId),
    categoryId: typeof s.categoryId === "string" && /^\d+$/.test(s.categoryId) ? s.categoryId : d.categoryId,
    language: typeof s.language === "string" ? s.language : d.language,
    audioLanguage: typeof s.audioLanguage === "string" ? s.audioLanguage : d.audioLanguage,
    privacy: s.privacy === "public" || s.privacy === "unlisted" ? s.privacy : "private",
    scheduleAt: str(s.scheduleAt),
    madeForKids: typeof s.madeForKids === "boolean" ? s.madeForKids : null,
    syntheticMedia: s.syntheticMedia === true,
    license: s.license === "creativeCommon" ? "creativeCommon" : "youtube",
    embeddable: s.embeddable !== false,
    publicStats: s.publicStats !== false,
    notify: s.notify !== false,
    setThumbnail: s.setThumbnail !== false,
    uploadCaptions: s.uploadCaptions === true,
    playlistId: str(s.playlistId),
  };
  const p = r.pending as Record<string, unknown> | null | undefined;
  const pending = p && typeof p.handle === "string" && typeof p.assetId === "string" && typeof p.size === "number" ? { handle: p.handle, assetId: p.assetId, size: p.size, channelId: str(p.channelId), startedAt: numOrNull(p.startedAt) ?? 0 } : null;
  return {
    settings,
    videoId: str(r.videoId),
    channelId: str(r.channelId),
    channelTitle: str(r.channelTitle),
    uploadedAssetId: str(r.uploadedAssetId),
    uploadedAt: numOrNull(r.uploadedAt),
    pending,
    thumbnailSetAt: numOrNull(r.thumbnailSetAt),
    thumbnailSetAssetId: str(r.thumbnailSetAssetId),
    captionsAt: numOrNull(r.captionsAt),
    playlistAdded: str(r.playlistAdded),
    metaSyncedAt: numOrNull(r.metaSyncedAt),
    syncedMeta: typeof r.syncedMeta === "string" ? r.syncedMeta : null,
  };
}

/** For duplicates and imports: keep the form choices, not the link to an uploaded video. */
export function forkYouTube(raw: unknown): YouTubeLink | null {
  const n = normalizeYouTube(raw);
  return n ? { ...emptyLink(), settings: { ...n.settings, assetId: null, scheduleAt: null } } : null;
}
