"use client";

import { useCallback, useEffect, useState } from "react";
import type { ProviderStatus } from "@/server/providers/registry";

export type { ProviderStatus };

interface State {
  providers: ProviderStatus[] | null;
  checkedAt: string | null;
  error: string | null;
  loading: boolean;
}

let cache: { providers: ProviderStatus[]; checkedAt: string } | null = null;

export function useIntegrations() {
  const [state, setState] = useState<State>({ providers: cache?.providers ?? null, checkedAt: cache?.checkedAt ?? null, error: null, loading: !cache });

  const refresh = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await fetch("/api/integrations", { cache: "no-store" });
      if (!res.ok) throw new Error(`Status check failed (HTTP ${res.status})`);
      const data = (await res.json()) as { providers: ProviderStatus[]; checkedAt: string };
      cache = data;
      setState({ providers: data.providers, checkedAt: data.checkedAt, error: null, loading: false });
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : "Could not reach the server." }));
    }
  }, []);

  useEffect(() => {
    if (!cache) void refresh();
  }, [refresh]);

  return { ...state, refresh };
}
