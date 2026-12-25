"use client";

import { create } from "zustand";
import { threadRepo } from "@/lib/db";
import type { AssistantThread, ChatMessage } from "@/lib/types";

export const STUDIO_THREAD = "studio";
const MAX_MESSAGES = 200;

interface ThreadState {
  threads: Record<string, AssistantThread>;
  loading: Record<string, boolean>;
  error: string | null;
  load: (id: string) => Promise<void>;
  setMessages: (id: string, fn: (m: ChatMessage[]) => ChatMessage[]) => Promise<void>;
  clear: (id: string) => Promise<void>;
}

/** Assistant conversations, one per project plus a general "studio" thread, kept in IndexedDB. */
export const useThreads = create<ThreadState>((set, get) => ({
  threads: {},
  loading: {},
  error: null,

  load: async (id) => {
    if (get().threads[id] || get().loading[id]) return;
    set({ loading: { ...get().loading, [id]: true } });
    try {
      const t = (await threadRepo.get(id)) ?? { id, messages: [], updatedAt: 0 };
      set({ threads: { ...get().threads, [id]: t }, loading: { ...get().loading, [id]: false }, error: null });
    } catch (e) {
      set({ loading: { ...get().loading, [id]: false }, error: e instanceof Error ? e.message : "Could not load the conversation." });
    }
  },

  setMessages: async (id, fn) => {
    const current = get().threads[id] ?? { id, messages: [], updatedAt: 0 };
    const next: AssistantThread = { ...current, messages: fn(current.messages).slice(-MAX_MESSAGES), updatedAt: Date.now() };
    set({ threads: { ...get().threads, [id]: next } });
    await threadRepo.put(next);
  },

  clear: async (id) => {
    set({ threads: { ...get().threads, [id]: { id, messages: [], updatedAt: Date.now() } } });
    await threadRepo.remove(id);
  },
}));
