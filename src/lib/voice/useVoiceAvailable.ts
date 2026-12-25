"use client";

import { useIntegrations } from "@/lib/useIntegrations";

/** Whether the server has a voice provider configured (ElevenLabs). */
export function useVoiceAvailable() {
  const { providers, loading, error, refresh } = useIntegrations();
  const eleven = providers?.find((p) => p.id === "elevenlabs") ?? null;
  return { available: !!eleven?.configured, provider: eleven, loading: loading && !providers, error, refresh };
}
