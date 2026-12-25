import "server-only";

import { finalPrompt, type ImageOutput } from "@/lib/images/protocol";
import { ImageError, notConfigured, randomSeed, readBody, statusError, transportError, type ImageAdapter, type PollResult } from "./common";

const NAME = "Replicate";

function config(env: NodeJS.ProcessEnv = process.env) {
  const token = env.REPLICATE_API_TOKEN?.trim();
  const base = env.REPLICATE_API_BASE_URL?.trim().replace(/\/+$/, "") || "https://api.replicate.com/v1";
  return token ? { token, base } : null;
}

const JOB = /^[a-z0-9]{8,64}$/;

interface Prediction {
  id?: string;
  status?: string;
  output?: unknown;
  error?: unknown;
  input?: { seed?: unknown };
}

function toResult(p: Prediction): PollResult {
  const id = typeof p.id === "string" ? p.id : "";
  if (p.status === "succeeded") {
    // schnell/dev return an array of URLs; 1.1-pro and kontext return one URL.
    const list = Array.isArray(p.output) ? p.output : [p.output];
    const images: ImageOutput[] = list.filter((u): u is string => typeof u === "string").map((url) => ({ url }));
    if (!images.length) throw new ImageError("expired", "Replicate has already deleted this result (outputs are kept for one hour).", 410);
    return { status: "done", images, seed: typeof p.input?.seed === "number" ? p.input.seed : null };
  }
  if (p.status === "failed") {
    const msg = typeof p.error === "string" ? p.error : "";
    if (/nsfw|flagged|safety|sensitive/i.test(msg)) throw new ImageError("content_policy", "Replicate's safety filter blocked this request. Change the prompt or input image.", 400);
    throw new ImageError("provider_error", `The model failed${msg ? `: ${msg.slice(0, 200)}` : "."}`, 502);
  }
  if (p.status === "canceled" || p.status === "aborted") throw new ImageError("aborted", "The job was cancelled.", 499);
  if (!JOB.test(id)) throw new ImageError("provider_error", "Replicate did not return a prediction id.", 502);
  return { status: "pending", job: id };
}

function replicateError(status: number, json: Record<string, unknown> | null, text: string): ImageError {
  const detail = typeof json?.detail === "string" ? json.detail : typeof json?.title === "string" ? json.title : text;
  if (status === 402) return new ImageError("credits", "Your Replicate account has no credit. Add a payment method or credit at replicate.com.", 402);
  return statusError(status, NAME, detail);
}

export const replicate: ImageAdapter = {
  configured: (env) => config(env) !== null,

  async generate(req, model, signal) {
    const c = config();
    if (!c) throw notConfigured(NAME, "REPLICATE_API_TOKEN");
    const input: Record<string, unknown> = {
      prompt: finalPrompt(req.prompt, req.negative),
      seed: req.seed ?? randomSeed(),
      aspect_ratio: req.aspect,
    };
    const image = req.images?.[0];
    if (model.id.endsWith("flux-schnell") || model.id.endsWith("flux-dev")) {
      input.num_outputs = Math.min(Math.max(1, req.count), model.maxPerRequest);
      input.output_format = "webp";
      input.output_quality = 90;
      if (image && model.strength) {
        input.image = image;
        input.prompt_strength = Math.min(1, Math.max(0.05, req.strength ?? 0.6));
      }
    } else if (model.id.endsWith("flux-1.1-pro")) {
      input.output_format = "webp";
      input.output_quality = 90;
      input.safety_tolerance = 2;
      if (image) input.image_prompt = image;
    } else if (model.id.endsWith("flux-kontext-pro")) {
      if (!image) throw new ImageError("bad_request", `${model.label} edits an image: choose an input image first.`, 400);
      input.input_image = image;
      input.output_format = "jpg";
      input.safety_tolerance = 2;
    }

    let res: Response;
    try {
      res = await fetch(`${c.base}/models/${model.id}/predictions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json", Prefer: "wait=25" },
        body: JSON.stringify({ input }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(40_000)]),
      });
    } catch (e) {
      throw transportError(e, NAME);
    }
    const { json, text } = await readBody(res);
    if (!res.ok) throw replicateError(res.status, json, text);
    return toResult((json ?? {}) as Prediction);
  },

  validJob: (job) => JOB.test(job),

  async poll(job, signal) {
    const c = config();
    if (!c) throw notConfigured(NAME, "REPLICATE_API_TOKEN");
    let res: Response;
    try {
      res = await fetch(`${c.base}/predictions/${job}`, { headers: { Authorization: `Bearer ${c.token}` }, signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
    } catch (e) {
      throw transportError(e, NAME);
    }
    const { json, text } = await readBody(res);
    if (res.status === 404) throw new ImageError("expired", "Replicate no longer has this job (they are kept for one hour).", 410);
    if (!res.ok) throw replicateError(res.status, json, text);
    return toResult((json ?? {}) as Prediction);
  },

  async cancel(job) {
    const c = config();
    if (!c) return;
    await fetch(`${c.base}/predictions/${job}/cancel`, { method: "POST", headers: { Authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
  },

  outputHost(host) {
    if (host === "replicate.delivery" || host.endsWith(".replicate.delivery")) return true;
    const base = process.env.REPLICATE_API_BASE_URL?.trim();
    return !!base && host === new URL(base).host;
  },

  outputHeaders(): Record<string, string> {
    const c = config();
    return c ? { Authorization: `Bearer ${c.token}` } : {};
  },
};
