import { connection } from "next/server";
import { CAPTIONS_MAX_BYTES } from "@/lib/youtube/protocol";
import { insertCaptions } from "@/server/youtube/api";
import { errorResponse, ytFail } from "@/server/youtube/errors";
import { guardYouTube, noStore, readBody, VIDEO_ID } from "@/server/youtube/route";
import { access } from "@/server/youtube/session";

/** POST /api/youtube/captions — body { videoId, language, name, srt } (400 quota units). */
export async function POST(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const parsed = await readBody(request, CAPTIONS_MAX_BYTES + 2_000);
  if (!parsed.ok) return parsed.response;
  const { videoId, language, name, srt } = parsed.body;
  if (typeof videoId !== "string" || !VIDEO_ID.test(videoId)) return ytFail(400, "bad_request", "That isn't a YouTube video id.");
  if (typeof language !== "string" || !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(language)) return ytFail(400, "bad_request", "Choose the captions' language.");
  if (typeof srt !== "string" || !/-->/.test(srt)) return ytFail(400, "bad_request", "There are no timed captions to upload.");
  const label = typeof name === "string" ? name.slice(0, 100) : "";
  try {
    const { token } = await access(request, "manage");
    return Response.json({ id: await insertCaptions(token, videoId, language, label, srt, request.signal) }, { headers: noStore });
  } catch (e) {
    return errorResponse(e, "captions");
  }
}
