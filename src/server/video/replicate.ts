import "server-only";

import type { VideoResponse } from "@/lib/video/protocol";
import { ImageError as MediaError, notConfigured, randomSeed, readBody, statusError, transportError } from "@/server/images/common";
import type { VideoAdapter } from "./common";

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

function toResult(p: Prediction): VideoResponse {
  const id = typeof p.id === "string" ? p.id : "";
  if (p.status === "succeeded") {
    // Some video models return one URL, others a one-item list.
    const url = (Array.isArray(p.output) ? p.output : [p.output]).find((u): u is string => typeof u === "string");
    if (!url) throw new MediaError("expired", "Replicate has already deleted this result (outputs are kept for one hour).", 410);
    return { status: "done", url, seed: typeof p.input?.seed === "number" ? p.input.seed : null };
  }
  if (p.status === "failed") {
    const msg = typeof p.error === "string" ? p.error : "";
    if (/nsfw|flagged|safety|sensitive/i.test(msg)) throw new MediaError("content_policy", "Replicate's safety filter blocked this request. Change the prompt or start image.", 400);
    throw new MediaError("provider_error", `The model failed${msg ? `: ${msg.slice(0, 200)}` : "."}`, 502);
  }
  if (p.status === "canceled" || p.status === "aborted") throw new MediaError("aborted", "The job was cancelled.", 499);
  if (!JOB.test(id)) throw new MediaError("provider_error", "Replicate did not return a prediction id.", 502);
  return { status: "pending", job: id };
}

function replicateError(status: number, json: Record<string, unknown> | null, text: string): MediaError {
  const detail = typeof json?.detail === "string" ? json.detail : typeof json?.title === "string" ? json.title : text;
  if (status === 402) return new MediaError("credits", "Your Replicate account has no credit. Add a payment method or credit at replicate.com.", 402);
  return statusError(status, NAME, detail);
}

export const replicateVideo: VideoAdapter = {
  configured: (env) => config(env) !== null,

  async generate(req, model, signal) {
    const c = config();
    if (!c) throw notConfigured(NAME, "REPLICATE_API_TOKEN");
    if (model.id !== "wan-video/wan-2.7-i2v") throw new MediaError("bad_request", "Unknown model for this provider.", 400);
    // Field names from the model's README: first_frame, resolution (720p|1080p), duration (2–15).
    const input: Record<string, unknown> = {
      prompt: req.prompt.trim(),
      first_frame: req.image,
      resolution: req.resolution,
      duration: req.duration,
      seed: req.seed ?? randomSeed(),
      ...(req.negative ? { negative_prompt: req.negative } : {}),
    };
    let res: Response;
    try {
      // No `Prefer: wait`: video takes minutes, so the job is followed by polling.
      res = await fetch(`${c.base}/models/${model.id}/predictions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ input }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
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
    if (res.status === 404) throw new MediaError("expired", "Replicate no longer has this job (they are kept for one hour).", 410);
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
