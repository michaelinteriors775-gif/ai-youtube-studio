/**
 * Shapes shared by the YouTube routes (src/app/api/youtube) and the browser.
 * Tokens never appear here: the browser sees channel and video data only.
 */

export type Privacy = "private" | "unlisted" | "public";
export type LongUploads = "allowed" | "eligible" | "disallowed" | "longUploadsUnspecified";

export interface ChannelInfo {
  id: string;
  title: string;
  handle: string | null;
  thumbnail: string | null;
  /** Null when the channel hides its subscriber count. */
  subscribers: number | null;
  views: number;
  videos: number;
  longUploads: LongUploads;
  uploadsPlaylist: string | null;
  country: string | null;
}

export interface ScopeState {
  manage: boolean;
  read: boolean;
  analytics: boolean;
}

export interface StatusResponse {
  configured: boolean;
  problems: string[];
  /** Register this exact URI in the Google Cloud OAuth client. */
  redirectUri: string;
  connected: boolean;
  scopes: ScopeState;
  channel: ChannelInfo | null;
  /** The connection exists but the channel couldn't be read (e.g. no channel yet). */
  error: string | null;
}

export interface VideoSummary {
  id: string;
  title: string;
  thumbnail: string | null;
  privacy: Privacy;
  publishAt: string | null;
  publishedAt: string | null;
  /** uploaded | processed | failed | rejected | deleted */
  uploadStatus: string;
  failureReason: string | null;
  rejectionReason: string | null;
  /** processing | succeeded | failed | terminated, when YouTube reports it. */
  processing: string | null;
  /** ISO 8601 duration, e.g. PT4M13S. */
  duration: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
}

export interface VideoDetail extends VideoSummary {
  description: string;
  tags: string[];
  categoryId: string;
  madeForKids: boolean | null;
}

export interface VideoPage {
  videos: VideoSummary[];
  nextPageToken: string | null;
  total: number | null;
}

/** Metadata sent on upload and on update. Mirrors the parts of the YouTube video resource the studio sets. */
export interface VideoMeta {
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  defaultLanguage: string;
  defaultAudioLanguage: string;
  privacy: Privacy;
  /** ISO 8601 time; only with privacy "private". */
  publishAt: string | null;
  madeForKids: boolean;
  /** Discloses realistic altered or synthetic content. */
  syntheticMedia: boolean;
  license: "youtube" | "creativeCommon";
  embeddable: boolean;
  publicStats: boolean;
}

export interface Category {
  id: string;
  title: string;
}

export interface Playlist {
  id: string;
  title: string;
  privacy: Privacy;
  count: number;
}

export interface UploadStart {
  handle: string;
}

export type ChunkResult = { done: false; next: number } | { done: true; video: VideoSummary };

export interface AnalyticsTotals {
  views: number;
  minutes: number;
  avgDuration: number;
  subscribersGained: number;
  subscribersLost: number;
  likes: number;
  comments: number;
  shares: number;
}

export interface AnalyticsReport {
  start: string;
  end: string;
  totals: AnalyticsTotals;
  daily: { date: string; views: number; minutes: number; subscribers: number }[];
  top: { id: string; title: string; views: number; minutes: number; avgDuration: number }[];
}

/**
 * Upload chunk size: a multiple of 256 KiB (YouTube's rule) that stays under
 * the 4.5 MB request-body limit of Vercel functions, which relay each chunk.
 */
export const CHUNK_BYTES = 4 * 1024 * 1024;
/** Thumbnails are relayed in one request, so they share that limit. */
export const THUMBNAIL_MAX_BYTES = 4 * 1024 * 1024;
export const CAPTIONS_MAX_BYTES = 1024 * 1024;

export const LANGUAGES: { code: string; label: string }[] = [
  { code: "en", label: "English" },
  { code: "en-GB", label: "English (UK)" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "it", label: "Italian" },
  { code: "pt", label: "Portuguese" },
  { code: "pt-BR", label: "Portuguese (Brazil)" },
  { code: "nl", label: "Dutch" },
  { code: "pl", label: "Polish" },
  { code: "tr", label: "Turkish" },
  { code: "ru", label: "Russian" },
  { code: "uk", label: "Ukrainian" },
  { code: "ar", label: "Arabic" },
  { code: "hi", label: "Hindi" },
  { code: "id", label: "Indonesian" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "zh-Hans", label: "Chinese (Simplified)" },
  { code: "zh-Hant", label: "Chinese (Traditional)" },
  { code: "yo", label: "Yoruba" },
  { code: "ig", label: "Igbo" },
  { code: "ha", label: "Hausa" },
  { code: "sw", label: "Swahili" },
];

/** Daily quota units for each action, from Google's quota table (default 10,000 units a day; uploads have their own 100-a-day bucket). */
export const QUOTA = { update: 50, thumbnail: 50, captions: 400, playlistItem: 50, list: 1 } as const;
