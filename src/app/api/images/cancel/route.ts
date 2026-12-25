import { connection } from "next/server";
import { adapterFor, guardImages, imageFail } from "@/server/images";
import { readJson } from "@/server/voice/route-helpers";

/** POST /api/images/cancel { provider, job }. Best effort; always 204 for a valid job. */
export async function POST(request: Request) {
  await connection();
  const blocked = guardImages(request, "poll");
  if (blocked) return blocked;
  const parsed = await readJson(request, 2_000);
  if (!parsed.ok) return parsed.response;
  const adapter = adapterFor(parsed.body.provider);
  const job = parsed.body.job;
  if (!adapter?.cancel || !adapter.validJob || typeof job !== "string" || !adapter.validJob(job)) return imageFail(400, "bad_request", "Unknown job.");
  await adapter.cancel(job);
  return new Response(null, { status: 204 });
}
