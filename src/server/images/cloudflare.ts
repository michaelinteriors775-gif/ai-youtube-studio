import "server-only";

import { finalPrompt } from "@/lib/images/protocol";
import { ImageError, notConfigured, readBody, statusError, transportError, type ImageAdapter } from "./common";

const NAME = "Cloudflare Workers AI";

function config(env: NodeJS.ProcessEnv = process.env) {
  const account = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = env.CLOUDFLARE_API_TOKEN?.trim();
  const base = env.CLOUDFLARE_API_BASE_URL?.trim().replace(/\/+$/, "") || "https://api.cloudflare.com/client/v4";
  return account && token ? { account, token, base } : null;
}

/**
 * Workers AI text-to-image. flux-1-schnell accepts only `prompt` (≤ 2048) and
 * `steps` (≤ 8), and returns a base64 JPEG. It counts against the account's
 * free 10,000 neurons a day.
 */
export const cloudflare: ImageAdapter = {
  configured: (env) => config(env) !== null,

  async generate(req, model, signal) {
    const c = config();
    if (!c) throw notConfigured(NAME, "CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");
    if (!/^[a-f0-9]{32}$/i.test(c.account)) throw new ImageError("bad_request", "CLOUDFLARE_ACCOUNT_ID should be the 32-character account id from your Cloudflare dashboard.", 400);
    const prompt = finalPrompt(req.prompt, req.negative);
    if (prompt.length > model.maxPrompt) throw new ImageError("bad_request", `This model accepts prompts up to ${model.maxPrompt.toLocaleString()} characters (avoid-list included).`, 400);

    let res: Response;
    try {
      res = await fetch(`${c.base}/accounts/${c.account}/ai/run/${model.id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, steps: 6 }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
      });
    } catch (e) {
      throw transportError(e, NAME);
    }
    const { json, text } = await readBody(res);
    const errors = Array.isArray(json?.errors) ? (json!.errors as { code?: number; message?: string }[]) : [];
    const detail = errors.map((e) => e.message).filter(Boolean).join("; ") || text.slice(0, 200);
    if (!res.ok || json?.success === false) {
      if (res.status === 429 || /neuron|allocation|quota|limit/i.test(detail)) {
        throw new ImageError("rate_limited", "Cloudflare refused the request: the daily free allowance (resets 00:00 UTC) or the rate limit may be used up.", 429);
      }
      if (res.status === 401 || res.status === 403) throw new ImageError("auth", "Cloudflare rejected the API token. It needs Workers AI Read and Edit permissions for this account.", 401);
      if (/nsfw|safety|flagged/i.test(detail)) throw new ImageError("content_policy", "Cloudflare's safety filter blocked this prompt. Rephrase it.", 400);
      throw statusError(res.status === 200 ? 502 : res.status, NAME, detail);
    }
    const image = (json?.result as { image?: unknown } | undefined)?.image;
    if (typeof image !== "string" || image.length < 100) throw new ImageError("provider_error", "Cloudflare returned no image.", 502);
    return { status: "done", images: [{ data: image, mime: "image/jpeg" }], seed: null };
  },
};
