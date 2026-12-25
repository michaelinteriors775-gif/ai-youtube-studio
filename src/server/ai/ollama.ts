import "server-only";

import type { PromptSpec } from "./prompts";
import { errorFromStatus, ProviderError, readLines, type TextChunk, type TextProvider } from "./types";

export const DEFAULT_OLLAMA_MODEL = "llama3.1";

/** Ollama's native /api/chat streaming endpoint (newline-delimited JSON). */
export function createOllamaProvider(env: NodeJS.ProcessEnv): TextProvider {
  const base = (env.OLLAMA_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const model = env.OLLAMA_MODEL?.trim() || DEFAULT_OLLAMA_MODEL;
  const name = "Ollama";

  return {
    id: "ollama",
    name,
    model,
    async *generate(spec: PromptSpec, signal: AbortSignal): AsyncIterable<TextChunk> {
      let res: Response;
      try {
        res = await fetch(`${base}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            stream: true,
            messages: [{ role: "system", content: spec.system }, ...spec.messages],
            // Ollama constrains decoding to the schema when `format` is a JSON Schema.
            ...(spec.json ? { format: spec.json.schema } : {}),
            options: { num_predict: spec.maxTokens, num_ctx: 16384 },
          }),
          signal,
        });
      } catch {
        if (signal.aborted) return;
        throw new ProviderError("unreachable", "Could not reach Ollama. Is it running, and is OLLAMA_BASE_URL reachable from the server?");
      }
      if (!res.ok || !res.body) {
        let detail: string | undefined;
        try {
          detail = ((await res.json()) as { error?: string }).error;
        } catch {
          /* ignore */
        }
        if (res.status === 404) {
          throw new ProviderError("provider_error", `Ollama does not have the model "${model}". Run \`ollama pull ${model}\` or set OLLAMA_MODEL.`);
        }
        throw errorFromStatus(name, res.status, detail);
      }

      for await (const line of readLines(res.body, signal)) {
        if (!line.trim()) continue;
        let parsed: { message?: { content?: string }; done?: boolean; done_reason?: string; prompt_eval_count?: number; eval_count?: number; error?: string };
        try {
          parsed = JSON.parse(line);
        } catch {
          continue;
        }
        if (parsed.error) throw new ProviderError("provider_error", `Ollama: ${parsed.error.slice(0, 300)}`);
        if (parsed.message?.content) yield { type: "text", text: parsed.message.content };
        if (parsed.done) {
          yield {
            type: "done",
            stopReason: parsed.done_reason === "length" ? "length" : parsed.done_reason === "stop" ? "complete" : "other",
            usage: { inputTokens: parsed.prompt_eval_count, outputTokens: parsed.eval_count },
          };
          return;
        }
      }
      if (!signal.aborted) yield { type: "done", stopReason: "other" };
    },
  };
}
