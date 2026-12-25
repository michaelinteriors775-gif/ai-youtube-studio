import { connection } from "next/server";
import { MAX_VIDEO_INPUT_CHARS, MAX_VIDEO_NEGATIVE_CHARS, videoModel, type VideoAspect } from "@/lib/video/protocol";
import { guardVideo, MediaError, videoAdapterFor, videoFail } from "@/server/video";
import { readJson } from "@/server/voice/route-helpers";

export const maxDuration = 60;

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

/**
 * POST /api/video/generate
 * Body: VideoRequest. Submits a job and returns { status: "pending", job } to poll
 * through /api/video/status (or, rarely, a finished { url }). Errors are JSON { code, message }.
 */
export async function POST(request: Request) {
  await connection();
  const blocked = guardVideo(request);
  if (blocked) return blocked;
  const parsed = await readJson(request, 2_100_000);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body;

  const adapter = videoAdapterFor(b.provider);
  if (!adapter) return videoFail(400, "bad_request", "Unknown video provider.");
  const model = typeof b.model === "string" ? videoModel(b.model) : undefined;
  if (!model || model.provider !== b.provider) return videoFail(400, "bad_request", "Unknown model for this provider.");
  if (!adapter.configured(process.env)) return videoFail(503, "not_configured", "This video provider is not configured on the server. See Settings → Integrations.");

  const prompt = typeof b.prompt === "string" ? b.prompt.trim() : "";
  if (!prompt) return videoFail(400, "bad_request", "Describe the motion first.");
  if (prompt.length > model.maxPrompt) return videoFail(400, "bad_request", `${model.label} accepts prompts up to ${model.maxPrompt.toLocaleString()} characters.`);
  const negative = model.negative && typeof b.negative === "string" ? b.negative.trim().slice(0, MAX_VIDEO_NEGATIVE_CHARS) : "";
  if (!model.durations.includes(b.duration as number)) return videoFail(400, "bad_request", `${model.label} makes clips of ${model.durations.join(", ")} seconds.`);
  if (!model.resolutions.includes(b.resolution as string)) return videoFail(400, "bad_request", `${model.label} supports ${model.resolutions.join(", ")}.`);
  const aspect = model.aspects && model.aspects.includes(b.aspect as VideoAspect) ? (b.aspect as VideoAspect) : undefined;
  const seed = model.seed && Number.isInteger(b.seed) && (b.seed as number) >= 0 && (b.seed as number) <= 2_147_483_647 ? (b.seed as number) : undefined;
  const audio = model.audio && b.audio === true;

  let image: string | undefined;
  if (b.image !== undefined && b.image !== null) {
    if (typeof b.image !== "string" || b.image.length > MAX_VIDEO_INPUT_CHARS || !DATA_URL.test(b.image)) return videoFail(400, "bad_request", "The start image is not a supported JPEG, PNG or WebP, or is too large.");
    image = b.image;
  }
  if (model.imageRequired && !image) return videoFail(400, "bad_request", `${model.label} animates a start image: choose one first.`);

  try {
    const result = await adapter.generate({ provider: model.provider, model: model.id, prompt, negative, duration: b.duration as number, resolution: b.resolution as string, aspect, audio, seed, image }, model, request.signal);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof MediaError) return videoFail(e.status, e.code, e.message);
    console.error("[video/generate] unexpected error", e);
    return videoFail(500, "provider_error", "Submitting the video failed unexpectedly.");
  }
}
