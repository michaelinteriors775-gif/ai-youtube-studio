import { connection } from "next/server";
import { myChannel, uploads } from "@/server/youtube/api";
import { errorResponse, ytFail } from "@/server/youtube/errors";
import { guardYouTube, noStore } from "@/server/youtube/route";
import { access } from "@/server/youtube/session";

/** GET /api/youtube/videos?pageToken= — the channel's uploads, newest first. */
export async function GET(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  try {
    const { token } = await access(request, "read");
    const ch = await myChannel(token, request.signal);
    if (!ch?.uploadsPlaylist) return ytFail(404, "no_channel", "This Google account has no YouTube channel yet.");
    const pageToken = new URL(request.url).searchParams.get("pageToken");
    return Response.json(await uploads(token, ch.uploadsPlaylist, pageToken && pageToken.length < 200 ? pageToken : null, request.signal), { headers: noStore });
  } catch (e) {
    return errorResponse(e, "videos");
  }
}
