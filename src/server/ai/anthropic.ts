import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import type { PromptSpec } from "./prompts";
import { errorFromStatus, ProviderError, type TextChunk, type TextProvider } from "./types";

export const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";

/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);

/** Older models reject `output_config.effort`. */
function supportsEffort(model: string): boolean {
  return !/claude-(3|haiku-4|sonnet-4-5|opus-4-1|opus-4-0|sonnet-4-0|opus-4-2|sonnet-4-2)/.test(model);
}

export function createAnthropicProvider(env: NodeJS.ProcessEnv): TextProvider {
  const model = env.ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL;
  // Only the configured key: never pick up an ambient ANTHROPIC_AUTH_TOKEN from the host.
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, authToken: null });
  const name = "Anthropic Claude";

  return {
    id: "anthropic",
    name,
    model,
    async *generate(spec: PromptSpec, signal: AbortSignal): AsyncIterable<TextChunk> {
      const useFallback = FALLBACK_MODELS.has(model);
      try {
        const stream = client.beta.messages.stream(
          {
            model,
            max_tokens: spec.maxTokens,
            system: spec.system,
            messages: spec.messages,
            ...(supportsEffort(model) || spec.json
              ? {
                  output_config: {
                    ...(supportsEffort(model) ? { effort: spec.effort } : {}),
                    ...(spec.json ? { format: { type: "json_schema" as const, schema: spec.json.schema } } : {}),
                  },
                }
              : {}),
            // If a safety classifier declines, the API retries on a fallback
            // model inside the same request instead of returning a refusal.
            ...(useFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
          },
          { signal },
        );

        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            yield { type: "text", text: event.delta.text };
          }
        }

        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") {
          throw new ProviderError("refused", "The model declined this request. Try rephrasing it.");
        }
        yield {
          type: "done",
          stopReason: final.stop_reason === "max_tokens" ? "length" : final.stop_reason === "end_turn" ? "complete" : "other",
          usage: { inputTokens: final.usage.input_tokens, outputTokens: final.usage.output_tokens },
        };
      } catch (e) {
        if (e instanceof ProviderError) throw e;
        if (e instanceof Anthropic.APIUserAbortError || signal.aborted) return;
        if (e instanceof Anthropic.APIConnectionError) {
          throw new ProviderError("unreachable", "Could not reach the Anthropic API from the server.");
        }
        if (e instanceof Anthropic.APIError && typeof e.status === "number") {
          throw errorFromStatus(name, e.status, e.status === 400 || e.status === 404 ? e.message : undefined);
        }
        throw new ProviderError("provider_error", "Anthropic request failed unexpectedly.");
      }
    },
  };
}
