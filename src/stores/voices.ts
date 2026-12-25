"use client";

import { create } from "zustand";
import { voiceProfileRepo } from "@/lib/db";
import { newId } from "@/lib/format";
import type { VoiceProfile } from "@/lib/types";

interface VoiceState {
  profiles: VoiceProfile[];
  loaded: boolean;
  error: string | null;
  load: () => Promise<void>;
  create: (p: Omit<VoiceProfile, "id" | "createdAt" | "updatedAt">) => Promise<VoiceProfile>;
  update: (id: string, patch: Partial<Omit<VoiceProfile, "id" | "createdAt">>) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

const byName = (a: VoiceProfile, b: VoiceProfile) => a.name.localeCompare(b.name);

/** Saved voices (provider voice + model + settings), shared by all projects. */
export const useVoices = create<VoiceState>((set, get) => ({
  profiles: [],
  loaded: false,
  error: null,
  load: async () => {
    if (get().loaded) return;
    try {
      set({ profiles: await voiceProfileRepo.list(), loaded: true, error: null });
    } catch (e) {
      set({ loaded: true, error: e instanceof Error ? e.message : "Could not load voice profiles." });
    }
  },
  create: async (input) => {
    const now = Date.now();
    const profile: VoiceProfile = { ...input, id: newId("vp"), createdAt: now, updatedAt: now };
    await voiceProfileRepo.put(profile);
    set({ profiles: [...get().profiles, profile].sort(byName) });
    return profile;
  },
  update: async (id, patch) => {
    const cur = get().profiles.find((p) => p.id === id);
    if (!cur) return;
    const next = { ...cur, ...patch, updatedAt: Date.now() };
    await voiceProfileRepo.put(next);
    set({ profiles: get().profiles.map((p) => (p.id === id ? next : p)).sort(byName) });
  },
  remove: async (id) => {
    await voiceProfileRepo.remove(id);
    set({ profiles: get().profiles.filter((p) => p.id !== id) });
  },
}));
