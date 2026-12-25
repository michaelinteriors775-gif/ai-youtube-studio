"use client";

import { useIntegrations } from "@/lib/useIntegrations";
import { IMAGE_PROVIDER_IDS, type ImageProviderId } from "./protocol";

/** Image providers the server has keys for, in the studio's preferred order (free first). */
export function useImageProviders() {
  const { providers, loading, error, refresh } = useIntegrations();
  const configured = IMAGE_PROVIDER_IDS.filter((id) => providers?.some((p) => p.id === id && p.configured)) as ImageProviderId[];
  return { configured, providers, loading: loading && !providers, error, refresh };
}
