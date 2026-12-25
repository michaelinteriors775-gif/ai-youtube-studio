import { connection } from "next/server";
import { appOrigin } from "@/server/youtube/config";
import { YouTubeError } from "@/server/youtube/errors";
import { finishConnect } from "@/server/youtube/session";

/** GET /api/youtube/callback — Google redirects here after the consent screen. */
export async function GET(request: Request) {
  await connection();
  const origin = appOrigin(request);
  try {
    const back = await finishConnect(request);
    const u = new URL(back, origin);
    u.searchParams.set("yt", "connected");
    return redirect(u);
  } catch (e) {
    if (!(e instanceof YouTubeError)) console.error("[youtube/callback] unexpected error", e);
    const u = new URL("/channel", origin);
    u.searchParams.set("yt_error", e instanceof YouTubeError ? e.message : "Connecting to Google failed. Try again.");
    return redirect(u);
  }
}

// A 303 keeps the cookies set above and turns the next request into a plain GET.
function redirect(u: URL) {
  return new Response(null, { status: 303, headers: { Location: u.toString(), "Cache-Control": "no-store" } });
}
