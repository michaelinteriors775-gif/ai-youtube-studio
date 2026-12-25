import { connection } from "next/server";
import { analytics } from "@/server/youtube/api";
import { errorResponse, ytFail } from "@/server/youtube/errors";
import { guardYouTube, noStore, VIDEO_ID } from "@/server/youtube/route";
import { access } from "@/server/youtube/session";

const day = (d: Date) => d.toISOString().slice(0, 10);

/** GET /api/youtube/analytics?days=28&video= — channel (or one video's) views, watch time and subscribers. */
export async function GET(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const p = new URL(request.url).searchParams;
  const days = [7, 28, 90, 365].includes(Number(p.get("days"))) ? Number(p.get("days")) : 28;
  const videoId = p.get("video");
  if (videoId && !VIDEO_ID.test(videoId)) return ytFail(400, "bad_request", "That isn't a YouTube video id.");
  const end = new Date();
  const start = new Date(end.getTime() - (days - 1) * 86_400_000);
  try {
    const { token } = await access(request, "analytics");
    return Response.json(await analytics(token, day(start), day(end), videoId, request.signal), { headers: noStore });
  } catch (e) {
    return errorResponse(e, "analytics");
  }
}
