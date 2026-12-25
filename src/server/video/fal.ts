import "server-only";

import { VIDEO_MODELS, type VideoModel, type VideoRequest, type VideoResponse } from "@/lib/video/protocol";
import { ImageError as MediaError, notConfigured, randomSeed, readBody, statusError, transportError } from "@/server/images/common";
import type { VideoAdapter } from "./common";

const NAME = "fal.ai";

function config(env: NodeJS.ProcessEnv = process.env) {
  const key = env.FAL_KEY?.trim();
  const base = env.FAL_QUEUE_URL?.trim().replace(/\/+$/, "") || "https://queue.fal.run";
  return key ? { key, base } : null;
}

/** Queue status/result/cancel URLs use only owner/app, never the full endpoint path. */
const appPath = (modelId: string) => modelId.split("/").slice(0, 2).join("/");
const APPS = new Set(VIDEO_MODELS.filter((m) => m.provider === "fal").map((m) => appPath(m.id)));
const JOB = /^([a-z0-9-]+\/[a-z0-9.-]+)::([A-Za-z0-9-]{8,64})$/;

function headers(key: string): Record<string, string> {
  return {
    Authorization: `Key ${key}`,
    "Content-Type": "application/json",
    "X-Fal-Store-IO": "0",
    // Outputs are downloaded as soon as they are ready; keep them on fal's CDN for a day at most.
    "X-Fal-Object-Lifecycle-Preference": JSON.stringify({ expiration_duration_seconds: 86_400 }),
  };
}

function falError(status: number, json: Record<string, unknown> | null, text: string): MediaError {
  const detail = json?.detail;
  const items = Array.isArray(detail) ? (detail as { type?: string; msg?: string }[]) : [];
  const types = items.map((d) => d.type ?? "");
  const msg = items.map((d) => d.msg).filter(Boolean).join("; ") || (typeof detail === "string" ? detail : "") || text;
  if (types.includes("content_policy_violation")) return new MediaError("content_policy", "fal.ai's safety checker blocked this request. Change the prompt or start image.", 400);
  if (types.includes("file_download_error")) return new MediaError("bad_request", "fal.ai could not read the start image. Try a different image.", 400);
  if (types.some((t) => t.startsWith("image_too"))) return new MediaError("bad_request", `fal.ai did not accept the start image's size (${msg.slice(0, 160)}).`, 400);
  if (status === 403 && /balance|credit|billing|locked/i.test(msg)) return new MediaError("credits", "Your fal.ai account is out of credit. Top up in the fal dashboard.", 402);
  return statusError(status, NAME, msg);
}

/** Each model names its inputs differently; these follow fal's API pages. */
function input(req: VideoRequest, model: VideoModel): Record<string, unknown> {
  const prompt = req.prompt.trim();
  const seed = req.seed ?? randomSeed();
  switch (model.id) {
    case "alibaba/wan-3.0/image-to-video":
      return { prompt, start_image_url: req.image, duration: req.duration, resolution: req.resolution, aspect_ratio: req.aspect ?? "adaptive", audio: !!req.audio, seed };
    case "minimax/h3-max/image-to-video":
      return { prompt, ...(req.image ? { image_url: req.image } : {}), duration: req.duration, resolution: req.resolution, seed };
    case "fal-ai/veo3.1/fast/image-to-video":
      return { prompt, image_url: req.image, duration: `${req.duration}s`, resolution: req.resolution, aspect_ratio: req.aspect ?? "auto", generate_audio: !!req.audio, seed, ...(req.negative ? { negative_prompt: req.negative } : {}) };
    case "fal-ai/kling-video/v3/pro/image-to-video":
      return { prompt, start_image_url: req.image, duration: String(req.duration), generate_audio: !!req.audio, ...(req.negative ? { negative_prompt: req.negative } : {}) };
    default:
      throw new MediaError("bad_request", "Unknown model for this provider.", 400);
  }
}

export const falVideo: VideoAdapter = {
  configured: (env) => config(env) !== null,

  async generate(req, model, signal): Promise<VideoResponse> {
    const c = config();
    if (!c) throw notConfigured(NAME, "FAL_KEY");
    let res: Response;
    try {
      res = await fetch(`${c.base}/${model.id}`, { method: "POST", headers: headers(c.key), body: JSON.stringify(input(req, model)), signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) });
    } catch (e) {
      throw transportError(e, NAME);
    }
    const { json, text } = await readBody(res);
    if (!res.ok) throw falError(res.status, json, text);
    const id = typeof json?.request_id === "string" ? json.request_id : "";
    if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) throw new MediaError("provider_error", "fal.ai did not return a request id.", 502);
    return { status: "pending", job: `${appPath(model.id)}::${id}` };
  },

  validJob(job) {
    const m = JOB.exec(job);
    return !!m && APPS.has(m[1]);
  },

  async poll(job, signal): Promise<VideoResponse> {
    const c = config();
    if (!c) throw notConfigured(NAME, "FAL_KEY");
    const [, app, id] = JOB.exec(job)!;
    const url = `${c.base}/${app}/requests/${id}`;
    try {
      const s = await fetch(`${url}/status`, { headers: headers(c.key), signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
      const sb = await readBody(s);
      if (!s.ok) throw s.status === 404 ? new MediaError("expired", "fal.ai no longer has this job.", 410) : falError(s.status, sb.json, sb.text);
      if (sb.json?.status !== "COMPLETED") return { status: "pending", job };
      const r = await fetch(url, { headers: headers(c.key), signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
      const rb = await readBody(r);
      if (!r.ok) throw falError(r.status, rb.json, rb.text);
      const video = rb.json?.video as { url?: unknown } | undefined;
      if (typeof video?.url !== "string") throw new MediaError("provider_error", "fal.ai returned no video.", 502);
      return { status: "done", url: video.url, seed: typeof rb.json?.seed === "number" ? rb.json.seed : null };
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
