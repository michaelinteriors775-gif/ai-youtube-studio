import { connection } from "next/server";
import { parseMeta } from "@/lib/youtube/model";
import { updateVideo, video } from "@/server/youtube/api";
import { errorResponse, ytFail } from "@/server/youtube/errors";
import { guardYouTube, noStore, readBody, VIDEO_ID } from "@/server/youtube/route";
import { access } from "@/server/youtube/session";

/** GET /api/youtube/videos/:id — one video's details and processing state. */
export async function GET(request: Request, ctx: RouteContext<"/api/youtube/videos/[videoId]">) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const { videoId } = await ctx.params;
  if (!VIDEO_ID.test(videoId)) return ytFail(400, "bad_request", "That isn't a YouTube video id.");
  try {
    const { token } = await access(request, "read");
    const v = await video(token, videoId, request.signal);
    if (!v) return ytFail(404, "videoNotFound", "YouTube can't find that video. It may have been deleted.");
    return Response.json(v, { headers: noStore });
  } catch (e) {
    return errorResponse(e, "video");
  }
}

/** PATCH /api/youtube/videos/:id — body: VideoMeta. Updates the video on YouTube (50 quota units). */
export async function PATCH(request: Request, ctx: RouteContext<"/api/youtube/videos/[videoId]">) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const { videoId } = await ctx.params;
  if (!VIDEO_ID.test(videoId)) return ytFail(400, "bad_request", "That isn't a YouTube video id.");
  const parsed = await readBody(request, 64_000);
  if (!parsed.ok) return parsed.response;
  const meta = parseMeta(parsed.body.meta);
  if (!meta.ok) return ytFail(400, "bad_request", meta.message);
  try {
    const { token } = await access(request, "manage");
    return Response.json(await updateVideo(token, videoId, meta.meta, request.signal), { headers: noStore });
  } catch (e) {
    return errorResponse(e, "update");
  }
}
