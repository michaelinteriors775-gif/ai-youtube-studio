import "server-only";

import { finalPrompt, type ImageAspect } from "@/lib/images/protocol";
import { ImageError, notConfigured, readBody, statusError, transportError, type ImageAdapter } from "./common";

const NAME = "OpenAI";

/** Custom sizes: both edges multiples of 16, 655,360–8,294,400 pixels. */
const SIZES: Record<ImageAspect, string> = {
  "16:9": "1536x864",
  "9:16": "864x1536",
  "1:1": "1024x1024",
  "4:3": "1280x960",
  "3:4": "960x1280",
};

function config(env: NodeJS.ProcessEnv = process.env) {
  const key = env.OPENAI_API_KEY?.trim();
  const base = env.OPENAI_BASE_URL?.trim().replace(/\/+$/, "") || "https://api.openai.com/v1";
  return key ? { key, base } : null;
}

const BILLING = new Set(["credit_balance_exhausted", "insufficient_quota", "organization_spend_limit_exceeded", "project_spend_limit_exceeded", "api_key_spend_limit_exceeded", "organization_usage_limit_exceeded", "billing_hard_limit_reached"]);

/**
 * GPT Image. Without input images this is /images/generations; with them it is
 * /images/edits (JSON body, images as data URLs). Always one image per request,
 * returned as base64 WebP, so responses stay well under hosting body limits.
 */
export const openai: ImageAdapter = {
  configured: (env) => config(env) !== null,

  async generate(req, model, signal) {
    const c = config();
    if (!c) throw notConfigured(NAME, "OPENAI_API_KEY");
    const edit = !!req.images?.length;
    const body: Record<string, unknown> = {
      model: model.id,
      prompt: finalPrompt(req.prompt, req.negative),
      n: 1,
      size: SIZES[req.aspect],
      quality: req.quality ?? "medium",
      output_format: "webp",
      output_compression: 90,
    };
    if (edit) body.images = req.images!.map((image_url) => ({ image_url }));

    let res: Response;
    try {
      res = await fetch(`${c.base}/images/${edit ? "edits" : "generations"}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${c.key}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(280_000)]),
      });
    } catch (e) {
      throw transportError(e, NAME);
    }
    const { json, text } = await readBody(res);
    if (!res.ok) {
      const err = (json?.error ?? {}) as { code?: string; type?: string; message?: string };
      const code = err.code ?? "";
      if (code === "moderation_blocked" || err.type === "image_generation_user_error") {
        throw new ImageError("content_policy", "OpenAI's safety system blocked this request. Change the prompt or the reference images.", 400);
      }
      if (BILLING.has(code) || err.type === "insufficient_quota") {
        throw new ImageError("credits", "Your OpenAI account has no credit or has reached a spending limit. Check billing on the OpenAI platform.", 402);
      }
      if (res.status === 403 && /verif/i.test(err.message ?? "")) {
        throw new ImageError("forbidden", "OpenAI requires organization verification before using GPT Image models. Verify your organization on the OpenAI platform.", 403);
      }
      if (code === "model_not_found") throw new ImageError("not_found", `Your OpenAI account does not have access to ${model.label}.`, 404);
      throw statusError(res.status, NAME, err.message ?? text);
    }
    const data = Array.isArray(json?.data) ? (json!.data as { b64_json?: string }[]) : [];
    const images = data.filter((d) => typeof d.b64_json === "string").map((d) => ({ data: d.b64_json!, mime: "image/webp" }));
    if (!images.length) throw new ImageError("provider_error", "OpenAI returned no image.", 502);
    return { status: "done", images, seed: null };
  },
};
