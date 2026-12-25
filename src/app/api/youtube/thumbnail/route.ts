import { connection } from "next/server";
import { THUMBNAIL_MAX_BYTES } from "@/lib/youtube/protocol";
import { setThumbnail } from "@/server/youtube/api";
import { errorResponse, ytFail } from "@/server/youtube/errors";
import { declaresTooLarge } from "@/server/guard";
import { guardYouTube, noStore, VIDEO_ID } from "@/server/youtube/route";
import { access } from "@/server/youtube/session";

export const maxDuration = 60;

/** POST /api/youtube/thumbnail?videoId= — body: JPEG or PNG bytes (50 quota units). */
export async function POST(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const videoId = new URL(request.url).searchParams.get("videoId") ?? "";
  if (!VIDEO_ID.test(videoId)) return ytFail(400, "bad_request", "That isn't a YouTube video id.");
  const mime = request.headers.get("content-type") ?? "";
  if (mime !== "image/jpeg" && mime !== "image/png") return ytFail(400, "bad_request", "Thumbnails must be JPEG or PNG.");
  if (declaresTooLarge(request, THUMBNAIL_MAX_BYTES)) return ytFail(413, "bad_request", "The thumbnail is over 4 MB. Export it at 1280×720 in Thumbnail Studio.");
  const image = await request.arrayBuffer();
  if (image.byteLength < 4) return ytFail(400, "bad_request", "The image is empty.");
  if (image.byteLength > THUMBNAIL_MAX_BYTES) return ytFail(413, "bad_request", "The thumbnail is over 4 MB. Export it at 1280×720 in Thumbnail Studio.");
  try {
    const { token } = await access(request, "manage");
    return Response.json({ url: await setThumbnail(token, videoId, image, mime, request.signal) }, { headers: noStore });
  } catch (e) {
    return errorResponse(e, "thumbnail");
  }
}
