import { connection } from "next/server";
import { guardVideo, videoAdapterFor, videoFail } from "@/server/video";
import { readJson } from "@/server/voice/route-helpers";

/** POST /api/video/cancel { provider, job }. Best effort; always 204 for a valid job. */
export async function POST(request: Request) {
  await connection();
  const blocked = guardVideo(request, "poll");
  if (blocked) return blocked;
  const parsed = await readJson(request, 2_000);
  if (!parsed.ok) return parsed.response;
  const adapter = videoAdapterFor(parsed.body.provider);
  const job = parsed.body.job;
  if (!adapter || typeof job !== "string" || !adapter.validJob(job)) return videoFail(400, "bad_request", "Unknown job.");
  await adapter.cancel(job);
  return new Response(null, { status: 204 });
}
