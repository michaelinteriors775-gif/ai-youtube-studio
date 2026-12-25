import "server-only";

import type { PromptSpec } from "./prompts";
import { errorFromStatus, ProviderError, readLines, type TextChunk, type TextProvider } from "./types";

/**
 * Any endpoint that implements the OpenAI Chat Completions streaming API
 * (Groq, OpenRouter, Together, LM Studio, vLLM, ...). Plain fetch: no vendor SDK.
 */
export function createOpenAICompatibleProvider(env: NodeJS.ProcessEnv): TextProvider {
  const base = (env.OPENAI_COMPAT_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const key = (env.OPENAI_COMPAT_API_KEY ?? "").trim();
  const model = (env.OPENAI_COMPAT_MODEL ?? "").trim();
  const cap = Number(env.OPENAI_COMPAT_MAX_TOKENS) > 0 ? Number(env.OPENAI_COMPAT_MAX_TOKENS) : 8192;
  const name = "OpenAI-compatible endpoint";

  return {
    id: "openai-compatible",
    name,
    model,
    async *generate(spec: PromptSpec, signal: AbortSignal): AsyncIterable<TextChunk> {
      const system = spec.json
        ? `${spec.system}\n\nOutput must be a single JSON object that matches this JSON Schema:\n${JSON.stringify(spec.json.schema)}`
        : spec.system;

      let res: Response;
      try {
        res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model,
            stream: true,
            max_tokens: Math.min(spec.maxTokens, cap),
            messages: [{ role: "system", content: system }, ...spec.messages],
          }),
          signal,
        });
      } catch {
        if (signal.aborted) return;
        throw new ProviderError("unreachable", "Could not reach the OpenAI-compatible endpoint. Check OPENAI_COMPAT_BASE_URL.");
      }
      if (!res.ok || !res.body) {
        throw errorFromStatus(name, res.status, await safeErrorText(res));
      }

      let finish: string | null = null;
      let usage: { inputTokens?: number; outputTokens?: number } | undefined;
      for await (const line of readLines(res.body, signal)) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") break;
        let parsed: {
          choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number };
          error?: { message?: string };
        };
        try {
          parsed = JSON.parse(data);
        } catch {
          continue;
        }
        if (parsed.error) throw new ProviderError("provider_error", `${name}: ${String(parsed.error.message ?? "stream error").slice(0, 300)}`);
        const choice = parsed.choices?.[0];
        const text = choice?.delta?.content;
        if (text) yield { type: "text", text };
        if (choice?.finish_reason) finish = choice.finish_reason;
        if (parsed.usage) usage = { inputTokens: parsed.usage.prompt_tokens, outputTokens: parsed.usage.completion_tokens };
      }
      if (signal.aborted) return;
      yield { type: "done", stopReason: finish === "length" ? "length" : finish === "stop" ? "complete" : "other", usage };
    },
  };
}

async function safeErrorText(res: Response): Promise<string | undefined> {
  try {
    const text = await res.text();
    try {
      const j = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
      const msg = typeof j.error === "string" ? j.error : (j.error?.message ?? j.message);
      return msg ? String(msg) : undefined;
    } catch {
      return text.slice(0, 200) || undefined;
    }
  } catch {
    return undefined;
  }
}
