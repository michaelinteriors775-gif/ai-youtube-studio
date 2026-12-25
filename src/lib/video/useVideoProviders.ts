"use client";

import { useIntegrations } from "@/lib/useIntegrations";
import { VIDEO_PROVIDER_IDS, type VideoProviderId } from "./protocol";

/** AI video providers the server has keys for. Pan & zoom needs none. */
export function useVideoProviders() {
  const { providers, loading, error, refresh } = useIntegrations();
  const configured = VIDEO_PROVIDER_IDS.filter((id) => providers?.some((p) => p.id === id && p.configured)) as VideoProviderId[];
  return { configured, providers, loading: loading && !providers, error, refresh };
}
