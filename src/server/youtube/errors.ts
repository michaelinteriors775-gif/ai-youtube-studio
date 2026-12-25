import "server-only";

export class YouTubeError extends Error {
  constructor(public status: number, public code: string, message: string, public retryable = false) {
    super(message);
  }
}

export function ytFail(status: number, code: string, message: string) {
  return Response.json({ code, message }, { status, headers: { "Cache-Control": "no-store" } });
}

const stripTags = (s: string) => s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

/** Plain-language messages for the Google error reasons a creator is likely to meet. */
const REASONS: Record<string, string> = {
  quotaExceeded: "Your Google Cloud project has used its YouTube API quota for today. It resets at midnight Pacific time.",
  uploadLimitExceeded: "YouTube says this channel has reached its upload limit for now. Try again later.",
  youtubeSignupRequired: "This Google account has no YouTube channel yet. Create one on youtube.com, then connect again.",
  insufficientPermissions: "The connection is missing a permission this needs. Disconnect and connect again, leaving every box ticked.",
  forbidden: "YouTube refused this action for this channel.",
  videoNotFound: "YouTube can't find that video. It may have been deleted.",
  invalidTitle: "YouTube rejected the title.",
  invalidDescription: "YouTube rejected the description.",
  invalidTags: "YouTube rejected the tags.",
  invalidCategoryId: "That category isn't available. Choose another.",
  invalidPublishAt: "YouTube rejected the scheduled time. It must be in the future and the video must be private.",
  invalidImage: "YouTube couldn't use that image as a thumbnail.",
  mediaBodyRequired: "The upload had no video data.",
  playlistNotFound: "That playlist no longer exists.",
};

/** Turns a Google API error response into a YouTubeError. */
export async function googleError(res: Response, what: string): Promise<YouTubeError> {
  let reason = "";
  let message = "";
  try {
    const j = (await res.json()) as { error?: { message?: string; errors?: { reason?: string; message?: string }[] } | string; error_description?: string };
    if (typeof j.error === "string") {
      reason = j.error;
      message = j.error_description ?? "";
    } else {
      reason = j.error?.errors?.[0]?.reason ?? "";
      message = j.error?.message ?? j.error?.errors?.[0]?.message ?? "";
    }
  } catch {
    /* not JSON */
  }
  const known = REASONS[reason];
  const detail = known ?? (message ? stripTags(message).slice(0, 300) : `${what} failed (HTTP ${res.status}).`);
  if (res.status === 401) return new YouTubeError(401, "reconnect", "Google no longer accepts this connection. Connect your channel again.");
  if (res.status === 429 || res.status >= 500) return new YouTubeError(res.status === 429 ? 429 : 502, "provider_error", known ?? `YouTube had a problem with ${what.toLowerCase()} (HTTP ${res.status}). Try again.`, true);
  const status = res.status === 404 ? 404 : res.status === 403 ? 403 : 400;
  return new YouTubeError(status, reason || "provider_error", detail);
}

export function errorResponse(e: unknown, tag: string): Response {
  if (e instanceof YouTubeError) return ytFail(e.status, e.code, e.message);
  if (e instanceof Error && e.name === "AbortError") return ytFail(499, "aborted", "Cancelled.");
  console.error(`[youtube/${tag}] unexpected error`, e);
  return ytFail(502, "provider_error", "Couldn't reach YouTube. Check your connection and try again.");
}
