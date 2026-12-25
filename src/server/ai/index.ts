import "server-only";

import { TEXT_PROVIDER_IDS, type TextProviderId } from "@/lib/ai/protocol";
import { providerStatuses } from "@/server/providers/registry";
import { createAnthropicProvider } from "./anthropic";
import { createOllamaProvider } from "./ollama";
import { createOpenAICompatibleProvider } from "./openai-compatible";
import { ProviderError, type TextProvider } from "./types";

const factories: Record<TextProviderId, (env: NodeJS.ProcessEnv) => TextProvider> = {
  anthropic: createAnthropicProvider,
  "openai-compatible": createOpenAICompatibleProvider,
  ollama: createOllamaProvider,
};

export function configuredTextProviders(env: NodeJS.ProcessEnv = process.env): TextProviderId[] {
  const configured = new Set(providerStatuses(env).filter((p) => p.configured).map((p) => p.id));
  return TEXT_PROVIDER_IDS.filter((id) => configured.has(id));
}

/**
 * Returns the requested provider if it is configured, otherwise the first
 * configured one. Throws a `not_configured` error when there is none.
 */
export function resolveTextProvider(preferred: TextProviderId | undefined, env: NodeJS.ProcessEnv = process.env): TextProvider {
  const available = configuredTextProviders(env);
  if (available.length === 0) {
    throw new ProviderError("not_configured", "No text AI provider is configured on the server. Add one in Settings → Integrations.");
  }
  if (preferred && !available.includes(preferred)) {
    throw new ProviderError("not_configured", "The selected AI provider is not configured on the server. Pick another one or add its environment variables.");
  }
  const id = preferred ?? available[0];
  return factories[id](env);
}
