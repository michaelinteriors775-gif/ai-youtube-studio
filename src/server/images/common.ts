import "server-only";

import type { GenerateResponse, ImageErrorCode, ImageModel, ImageRequest } from "@/lib/images/protocol";

export class ImageError extends Error {
  constructor(
    public code: ImageErrorCode,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export type PollResult = GenerateResponse;

export interface ImageAdapter {
  configured(env: NodeJS.ProcessEnv): boolean;
  generate(req: ImageRequest, model: ImageModel, signal: AbortSignal): Promise<GenerateResponse>;
  /** Async providers only. `job` has already passed `validJob`. */
  poll?(job: string, signal: AbortSignal): Promise<PollResult>;
  cancel?(job: string): Promise<void>;
  validJob?(job: string): boolean;
  /** Output hosts the download proxy may fetch for this provider, and the headers it needs. */
  outputHost?(host: string): boolean;
  outputHeaders?(): Record<string, string>;
}

export const notConfigured = (name: string, env: string) =>
  new ImageError("not_configured", `${name} is not configured on the server. Add ${env} in Settings → Integrations.`, 503);

/** Network failure or abort while calling a provider. */
export function transportError(e: unknown, name: string): ImageError {
  if (e instanceof ImageError) return e;
  if (e instanceof Error && e.name === "AbortError") return new ImageError("aborted", "Cancelled.", 499);
  if (e instanceof Error && e.name === "TimeoutError") return new ImageError("unreachable", `${name} took too long to respond. Try again.`, 504);
  return new ImageError("unreachable", `Could not reach ${name}. Check the server's internet connection.`, 502);
}

/** Generic HTTP status → error, used when a provider gives no better code. */
export function statusError(status: number, name: string, detail: string): ImageError {
  const tail = detail ? ` (${detail.slice(0, 200)})` : "";
  if (status === 401) return new ImageError("auth", `${name} rejected the API key. Check it in your server environment.`, 401);
  if (status === 402) return new ImageError("credits", `Your ${name} account has no credit left for this. Add credit or check billing.`, 402);
  if (status === 403) return new ImageError("forbidden", `${name} refused this request — your account or key may not have access to this model.${tail}`, 403);
  if (status === 404) return new ImageError("not_found", `${name} could not find this model or job.${tail}`, 404);
  if (status === 429) return new ImageError("rate_limited", `${name} is rate limiting requests. Wait a moment and try again.`, 429);
  if (status === 400 || status === 422) return new ImageError("bad_request", `${name} could not accept these settings${tail}.`, 400);
  return new ImageError("provider_error", `${name} returned an error (${status})${tail}.`, 502);
}

export async function readBody(res: Response): Promise<{ json: Record<string, unknown> | null; text: string }> {
  const text = await res.text().catch(() => "");
  try {
    const json = JSON.parse(text);
    return { json: json && typeof json === "object" ? json : null, text };
  } catch {
    return { json: null, text };
  }
}

export const randomSeed = () => Math.floor(Math.random() * 2_147_483_647);
