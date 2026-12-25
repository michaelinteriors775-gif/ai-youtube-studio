import { connection } from "next/server";
import { appOrigin } from "@/server/youtube/config";
import { YouTubeError } from "@/server/youtube/errors";
import { beginConnect } from "@/server/youtube/session";

/** GET /api/youtube/connect?return=/channel — sends the browser to Google's consent screen. */
export async function GET(request: Request) {
  await connection();
  const back = new URL(request.url).searchParams.get("return") ?? "/channel";
  if (["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) return new Response("Start the connection from the studio.", { status: 403 });
  try {
    return go(await beginConnect(request, back));
  } catch (e) {
    const msg = e instanceof YouTubeError ? e.message : "Couldn't start the Google sign-in.";
    return redirectWithError(request, msg);
  }
}

function redirectWithError(request: Request, message: string) {
  const u = new URL("/channel", appOrigin(request));
  u.searchParams.set("yt_error", message);
  return go(u.toString());
}

// Built by hand (not Response.redirect) so the cookie set above is attached.
function go(location: string) {
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
}
