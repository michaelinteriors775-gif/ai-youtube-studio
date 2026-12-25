import { connection } from "next/server";
import { addToPlaylist, playlists } from "@/server/youtube/api";
import { errorResponse, ytFail } from "@/server/youtube/errors";
import { guardYouTube, noStore, readBody, VIDEO_ID } from "@/server/youtube/route";
import { access } from "@/server/youtube/session";

/** GET /api/youtube/playlists — your playlists. */
export async function GET(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  try {
    const { token } = await access(request, "read");
    return Response.json({ playlists: await playlists(token, request.signal) }, { headers: noStore });
  } catch (e) {
    return errorResponse(e, "playlists");
  }
}

/** POST /api/youtube/playlists — body { playlistId, videoId }: adds the video (50 quota units). */
export async function POST(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const parsed = await readBody(request, 2_000);
  if (!parsed.ok) return parsed.response;
  const { playlistId, videoId } = parsed.body;
  if (typeof playlistId !== "string" || !/^[A-Za-z0-9_-]{10,64}$/.test(playlistId) || typeof videoId !== "string" || !VIDEO_ID.test(videoId)) return ytFail(400, "bad_request", "Choose a playlist and a video.");
  try {
    const { token } = await access(request, "manage");
    await addToPlaylist(token, playlistId, videoId, request.signal);
    return Response.json({ ok: true }, { headers: noStore });
  } catch (e) {
    return errorResponse(e, "playlist-add");
  }
}
