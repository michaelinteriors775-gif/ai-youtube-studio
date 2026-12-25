import { connection } from "next/server";
import { ASPECTS, finalPrompt, imageModel, MAX_INPUT_IMAGE_CHARS, MAX_NEGATIVE_CHARS, type ImageAspect, type ImageQuality } from "@/lib/images/protocol";
import { adapterFor, guardImages, ImageError, imageFail } from "@/server/images";
import { readJson } from "@/server/voice/route-helpers";

export const maxDuration = 300;

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

/**
 * POST /api/images/generate
 * Body: ImageRequest. Returns GenerateResponse: finished images (base64 or
 * provider URLs to fetch through /api/images/fetch) or a pending job to poll.
 * Errors are JSON { code, message }.
 */
export async function POST(request: Request) {
  await connection();
  const blocked = guardImages(request);
  if (blocked) return blocked;
  const parsed = await readJson(request, 4_200_000);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body;

  const adapter = adapterFor(b.provider);
  if (!adapter) return imageFail(400, "bad_request", "Unknown image provider.");
  const model = typeof b.model === "string" ? imageModel(b.model) : undefined;
  if (!model || model.provider !== b.provider) return imageFail(400, "bad_request", "Unknown model for this provider.");
  if (!adapter.configured(process.env)) return imageFail(503, "not_configured", "This image provider is not configured on the server. See Settings → Integrations.");

  const prompt = typeof b.prompt === "string" ? b.prompt.trim() : "";
  if (!prompt) return imageFail(400, "bad_request", "Write a prompt first.");
  const negative = typeof b.negative === "string" ? b.negative.trim().slice(0, MAX_NEGATIVE_CHARS) : "";
  if (finalPrompt(prompt, negative).length > model.maxPrompt) return imageFail(400, "bad_request", `${model.label} accepts prompts up to ${model.maxPrompt.toLocaleString()} characters (avoid-list included).`);
  const aspect = (ASPECTS as readonly string[]).includes(b.aspect as string) ? (b.aspect as ImageAspect) : "16:9";
  const count = Number.isInteger(b.count) ? Math.min(Math.max(1, b.count as number), model.maxPerRequest) : 1;
  const seed = model.seed && Number.isInteger(b.seed) && (b.seed as number) >= 0 && (b.seed as number) <= 2_147_483_647 ? (b.seed as number) : undefined;
  const quality = model.quality && ["low", "medium", "high"].includes(b.quality as string) ? (b.quality as ImageQuality) : undefined;
  const strength = model.strength && typeof b.strength === "number" && b.strength > 0 && b.strength <= 1 ? b.strength : undefined;

  const rawImages = Array.isArray(b.images) ? b.images : [];
  if (rawImages.length > model.imageInputs) return imageFail(400, "bad_request", model.imageInputs ? `${model.label} accepts at most ${model.imageInputs} input image${model.imageInputs === 1 ? "" : "s"}.` : `${model.label} does not accept input images.`);
  const images: string[] = [];
  for (const img of rawImages) {
    if (typeof img !== "string" || img.length > MAX_INPUT_IMAGE_CHARS || !DATA_URL.test(img)) return imageFail(400, "bad_request", "An input image is not a supported JPEG, PNG or WebP, or is too large.");
    images.push(img);
  }
  if (model.imageRequired && !images.length) return imageFail(400, "bad_request", `${model.label} edits an image: choose an input image first.`);

  try {
    const result = await adapter.generate({ provider: model.provider, model: model.id, prompt, negative, aspect, count, seed, quality, images, strength }, model, request.signal);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ImageError) return imageFail(e.status, e.code, e.message);
    console.error("[images/generate] unexpected error", e);
    return imageFail(500, "provider_error", "Image generation failed unexpectedly.");
  }
}
