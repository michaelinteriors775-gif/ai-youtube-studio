"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { useIntegrations, type ProviderStatus } from "@/lib/useIntegrations";
import { isTextProviderId, TEXT_PROVIDER_IDS, type TextProviderId } from "./protocol";

const STORAGE_KEY = "kiln.textProvider";

interface PrefState {
  preferred: TextProviderId | null;
  hydrated: boolean;
  setPreferred: (id: TextProviderId) => void;
  hydrate: () => void;
}

/** The user's chosen text provider, remembered in this browser. */
export const useProviderPref = create<PrefState>((set, get) => ({
  preferred: null,
  hydrated: false,
  setPreferred: (id) => {
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      /* storage blocked: keep in memory */
    }
    set({ preferred: id });
  },
  hydrate: () => {
    if (get().hydrated) return;
    let v: string | null = null;
    try {
      v = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    set({ preferred: isTextProviderId(v) ? v : null, hydrated: true });
  },
}));

/** Text providers with live configuration status, and the one AI tasks will use. */
export function useTextProviders() {
  const { providers, loading, error, refresh } = useIntegrations();
  const preferred = useProviderPref((s) => s.preferred);
  const hydrate = useProviderPref((s) => s.hydrate);
  useEffect(() => hydrate(), [hydrate]);

  const text: ProviderStatus[] = (providers ?? [])
    .filter((p) => isTextProviderId(p.id))
    .sort((a, b) => TEXT_PROVIDER_IDS.indexOf(a.id as TextProviderId) - TEXT_PROVIDER_IDS.indexOf(b.id as TextProviderId));
  const configured = text.filter((p) => p.configured);
  const active = configured.find((p) => p.id === preferred) ?? configured[0] ?? null;

  return { providers: text, configured, active, loading: loading && !providers, error, refresh };
}
