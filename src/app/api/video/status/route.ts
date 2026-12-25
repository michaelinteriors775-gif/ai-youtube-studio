import { connection } from "next/server";
import { guardVideo, MediaError, videoAdapterFor, videoFail } from "@/server/video";
import { readJson } from "@/server/voice/route-helpers";

export const maxDuration = 60;

/** POST /api/video/status { provider, job } → VideoResponse (still pending, or done with a URL). */
export async function POST(request: Request) {
  await connection();
  const blocked = guardVideo(request, "poll");
  if (blocked) return blocked;
  const parsed = await readJson(request, 2_000);
  if (!parsed.ok) return parsed.response;
  const adapter = videoAdapterFor(parsed.body.provider);
  const job = parsed.body.job;
  if (!adapter || typeof job !== "string" || !adapter.validJob(job)) return videoFail(400, "bad_request", "Unknown job.");
  try {
    return Response.json(await adapter.poll(job, request.signal), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof MediaError) return videoFail(e.status, e.code, e.message);
    console.error("[video/status] unexpected error", e);
    return videoFail(500, "provider_error", "Checking the job failed unexpectedly.");
  }
}
