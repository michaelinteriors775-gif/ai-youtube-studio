"use client";

import { create } from "zustand";
import { yt } from "@/lib/youtube/client";
import type { StatusResponse } from "@/lib/youtube/protocol";

interface YouTubeState {
  status: StatusResponse | null;
  loading: boolean;
  error: string | null;
  load: (force?: boolean) => Promise<StatusResponse | null>;
  disconnect: () => Promise<boolean>;
}

/** Connection status, shared by Channel Manager, publishing and the project page. */
export const useYouTube = create<YouTubeState>((set, get) => ({
  status: null,
  loading: false,
  error: null,
  load: async (force = false) => {
    if (get().loading || (get().status && !force)) return get().status;
    set({ loading: true, error: null });
    try {
      const status = await yt.status();
      set({ status, loading: false });
      return status;
    } catch (e) {
      set({ loading: false, error: e instanceof Error ? e.message : "Couldn't check the YouTube connection." });
      return null;
    }
  },
  disconnect: async () => {
    const { revoked } = await yt.disconnect();
    set({ status: null });
    await get().load(true);
    return revoked;
  },
}));
