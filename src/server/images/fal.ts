import "server-only";

import { finalPrompt, IMAGE_MODELS, type ImageAspect, type ImageOutput } from "@/lib/images/protocol";
import { ImageError, notConfigured, randomSeed, readBody, statusError, transportError, type ImageAdapter, type PollResult } from "./common";

const NAME = "fal.ai";

const SIZE_ENUM: Record<ImageAspect, string> = {
  "16:9": "landscape_16_9",
  "9:16": "portrait_16_9",
  "1:1": "square_hd",
  "4:3": "landscape_4_3",
  "3:4": "portrait_4_3",
};

function config(env: NodeJS.ProcessEnv = process.env) {
  const key = env.FAL_KEY?.trim();
  const base = env.FAL_QUEUE_URL?.trim().replace(/\/+$/, "") || "https://queue.fal.run";
  return key ? { key, base } : null;
}

/** Queue URLs use only owner/app ("fal-ai/flux"), never the full endpoint path. */
const appPath = (modelId: string) => modelId.split("/").slice(0, 2).join("/");
const APPS = new Set(IMAGE_MODELS.filter((m) => m.provider === "fal").map((m) => appPath(m.id)));
const JOB = /^([a-z0-9-]+\/[a-z0-9.-]+)::([A-Za-z0-9-]{8,64})$/;

function headers(key: string): Record<string, string> {
  return {
    Authorization: `Key ${key}`,
    "Content-Type": "application/json",
    // Don't keep prompts and outputs in fal's request history; outputs expire after a day
    // (the studio downloads them within seconds).
    "X-Fal-Store-IO": "0",
    "X-Fal-Object-Lifecycle-Preference": JSON.stringify({ expiration_duration_seconds: 86_400 }),
  };
}

/** fal's 422 bodies are `detail: [{ type, msg }]`; infrastructure errors are `{ detail, error_type }`. */
function falError(status: number, json: Record<string, unknown> | null, text: string): ImageError {
  const detail = json?.detail;
  const items = Array.isArray(detail) ? (detail as { type?: string; msg?: string }[]) : [];
  const types = items.map((d) => d.type ?? "");
  const msg = items.map((d) => d.msg).filter(Boolean).join("; ") || (typeof detail === "string" ? detail : "") || text;
  if (types.includes("content_policy_violation")) return new ImageError("content_policy", "fal.ai's safety checker blocked this request. Change the prompt or input image.", 400);
  if (types.includes("file_download_error")) return new ImageError("bad_request", "fal.ai could not read the input image. Try a different image.", 400);
  if (types.some((t) => t.startsWith("image_too"))) return new ImageError("bad_request", `fal.ai did not accept the input image size (${msg.slice(0, 160)}).`, 400);
  if (status === 403 && /balance|credit|billing|locked/i.test(msg)) return new ImageError("credits", "Your fal.ai account is out of credit. Top up in the fal dashboard.", 402);
  return statusError(status, NAME, msg);
}

function outputs(json: Record<string, unknown> | null): ImageOutput[] {
  const images = Array.isArray(json?.images) ? (json!.images as { url?: unknown }[]) : [];
  return images.filter((i) => typeof i.url === "string").map((i) => ({ url: i.url as string }));
}

export const fal: ImageAdapter = {
  configured: (env) => config(env) !== null,

  async generate(req, model, signal) {
    const c = config();
    if (!c) throw notConfigured(NAME, "FAL_KEY");
    const seed = req.seed ?? randomSeed();
    const input: Record<string, unknown> = {
      prompt: finalPrompt(req.prompt, req.negative),
      num_images: Math.min(Math.max(1, req.count), model.maxPerRequest),
      seed,
      output_format: "jpeg",
    };
    if (model.imageRequired) {
      if (!req.images?.[0]) throw new ImageError("bad_request", `${model.label} edits an image: choose an input image first.`, 400);
      input.image_url = req.images[0];
      input.aspect_ratio = req.aspect;
      input.safety_tolerance = "2";
    } else {
      input.image_size = SIZE_ENUM[req.aspect];
      if (model.id.includes("flux-pro")) input.safety_tolerance = "2";
      else input.enable_safety_checker = true;
    }

    let res: Response;
    try {
      res = await fetch(`${c.base}/${model.id}`, { method: "POST", headers: headers(c.key), body: JSON.stringify(input), signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) });
    } catch (e) {
      throw transportError(e, NAME);
    }
    const { json, text } = await readBody(res);
    if (!res.ok) throw falError(res.status, json, text);
    const id = typeof json?.request_id === "string" ? json.request_id : "";
    if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) throw new ImageError("provider_error", "fal.ai did not return a request id.", 502);
    return { status: "pending", job: `${appPath(model.id)}::${id}` };
  },

  validJob(job) {
    const m = JOB.exec(job);
    return !!m && APPS.has(m[1]);
  },

  async poll(job, signal): Promise<PollResult> {
    const c = config();
    if (!c) throw notConfigured(NAME, "FAL_KEY");
    const [, app, id] = JOB.exec(job)!;
    const url = `${c.base}/${app}/requests/${id}`;
    try {
      const s = await fetch(`${url}/status`, { headers: headers(c.key), signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
      const sb = await readBody(s);
      if (!s.ok) throw s.status === 404 ? new ImageError("expired", "fal.ai no longer has this job.", 410) : falError(s.status, sb.json, sb.text);
      if (sb.json?.status !== "COMPLETED") return { status: "pending", job };
      const r = await fetch(url, { headers: headers(c.key), signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
      const rb = await readBody(r);
      if (!r.ok) throw falError(r.status, rb.json, rb.text);
      const images = outputs(rb.json);
      const nsfw = Array.isArray(rb.json?.has_nsfw_concepts) && (rb.json!.has_nsfw_concepts as unknown[]).some(Boolean);
      if (!images.length) throw new ImageError(nsfw ? "content_policy" : "provider_error", nsfw ? "fal.ai's safety checker blocked the result." : "fal.ai returned no image.", 502);
      return { status: "done", images, seed: typeof rb.json?.seed === "number" ? rb.json.seed : null };
    } catch (e) {
      throw transportError(e, NAME);
    }
  },

  async cancel(job) {
    const c = config();
    if (!c) return;
    const [, app, id] = JOB.exec(job)!;
    await fetch(`${c.base}/${app}/requests/${id}/cancel`, { method: "PUT", headers: headers(c.key), signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
  },

  outputHost(host) {
    if (host === "fal.media" || host.endsWith(".fal.media")) return true;
    const base = process.env.FAL_QUEUE_URL?.trim();
    return !!base && host === new URL(base).host;
  },
};
