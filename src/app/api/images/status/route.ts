import { connection } from "next/server";
import { adapterFor, guardImages, ImageError, imageFail } from "@/server/images";
import { readJson } from "@/server/voice/route-helpers";

export const maxDuration = 60;

/** POST /api/images/status { provider, job } → GenerateResponse (still pending, or done). */
export async function POST(request: Request) {
  await connection();
  const blocked = guardImages(request, "poll");
  if (blocked) return blocked;
  const parsed = await readJson(request, 2_000);
  if (!parsed.ok) return parsed.response;
  const adapter = adapterFor(parsed.body.provider);
  const job = parsed.body.job;
  if (!adapter?.poll || !adapter.validJob || typeof job !== "string" || !adapter.validJob(job)) return imageFail(400, "bad_request", "Unknown job.");
  try {
    return Response.json(await adapter.poll(job, request.signal), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ImageError) return imageFail(e.status, e.code, e.message);
    console.error("[images/status] unexpected error", e);
    return imageFail(500, "provider_error", "Checking the job failed unexpectedly.");
  }
}
