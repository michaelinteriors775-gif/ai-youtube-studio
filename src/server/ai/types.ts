import "server-only";

import type { AiErrorCode, TextProviderId } from "@/lib/ai/protocol";
import type { PromptSpec } from "./prompts";

export type TextChunk =
  | { type: "text"; text: string }
  | { type: "done"; stopReason: "complete" | "length" | "other"; usage?: { inputTokens?: number; outputTokens?: number } };

export interface TextProvider {
  id: TextProviderId;
  name: string;
  model: string;
  generate(spec: PromptSpec, signal: AbortSignal): AsyncIterable<TextChunk>;
}

/** An error whose message is safe to show to the user (never contains secrets). */
export class ProviderError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Maps an HTTP status from an upstream provider to a user-facing error. */
export function errorFromStatus(providerName: string, status: number, detail?: string): ProviderError {
  const suffix = detail ? ` (${detail.slice(0, 300)})` : "";
  if (status === 401 || status === 403) return new ProviderError("auth", `${providerName} rejected the credentials. Check the API key in your server environment.`);
  if (status === 404) return new ProviderError("provider_error", `${providerName} could not find the model or endpoint. Check the model name and base URL.${suffix}`);
  if (status === 429) return new ProviderError("rate_limited", `${providerName} is rate limiting requests or the account is out of quota. Try again shortly.`);
  if (status === 529 || status === 503) return new ProviderError("overloaded", `${providerName} is temporarily overloaded. Try again in a minute.`);
  if (status >= 400 && status < 500) return new ProviderError("bad_request", `${providerName} rejected the request${suffix}.`);
  return new ProviderError("provider_error", `${providerName} returned an error (HTTP ${status}).`);
}

/** Splits a byte stream into lines, for NDJSON and SSE parsing. */
export async function* readLines(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      if (signal.aborted) return;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, "");
        buffer = buffer.slice(nl + 1);
        yield line;
      }
    }
    buffer += decoder.decode();
    if (buffer) yield buffer;
  } finally {
    reader.releaseLock();
  }
}
