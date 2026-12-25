"use client";

import { create } from "zustand";
import type { ThumbnailDoc } from "@/lib/thumbnail/model";
import type { SaveState } from "./editor";
import { useProjects } from "./projects";

const HISTORY = 100;
const SAVE_DELAY = 600;

interface ThumbnailState {
  projectId: string | null;
  doc: ThumbnailDoc | null;
  past: ThumbnailDoc[];
  future: ThumbnailDoc[];
  selection: string | null;
  save: SaveState;
  open: (projectId: string, doc: ThumbnailDoc | null) => void;
  flush: () => Promise<void>;
  close: () => Promise<void>;
  /** A finished edit: one undo step, then saved. */
  commit: (next: ThumbnailDoc, selection?: string | null) => void;
  /** Drags change the document without history; `endGesture` records one step. */
  beginGesture: () => void;
  preview: (next: ThumbnailDoc) => void;
  endGesture: () => void;
  undo: () => void;
  redo: () => void;
  select: (id: string | null) => void;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let gestureBase: ThumbnailDoc | null = null;

export const useThumbnail = create<ThumbnailState>((set, get) => {
  const persist = async () => {
    timer = null;
    const { projectId, doc } = get();
    if (!projectId || !doc) return;
    set({ save: "saving" });
    try {
      await useProjects.getState().update(projectId, { thumbnail: { ...doc, updatedAt: Date.now() } });
      set({ save: timer ? "pending" : "saved" });
    } catch {
      set({ save: "error" });
    }
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    set({ save: "pending" });
    timer = setTimeout(() => void persist(), SAVE_DELAY);
  };
  const keep = (doc: ThumbnailDoc, id: string | null) => (id && doc.layers.some((l) => l.id === id) ? id : null);

  return {
    projectId: null,
    doc: null,
    past: [],
    future: [],
    selection: null,
    save: "saved",

    open: (projectId, doc) => {
      if (timer) clearTimeout(timer);
      timer = null;
      gestureBase = null;
      set({ projectId, doc, past: [], future: [], selection: null, save: "saved" });
    },
    flush: async () => {
      if (!timer) return;
      clearTimeout(timer);
      await persist();
    },
    close: async () => {
      await get().flush();
      set({ projectId: null, doc: null, past: [], future: [], selection: null });
    },
    commit: (next, selection) => {
      const { doc, past } = get();
      if (!doc) {
        set({ doc: next, ...(selection !== undefined ? { selection } : {}) });
        schedule();
        return;
      }
      if (next === doc) return;
      set({ doc: next, past: [...past, doc].slice(-HISTORY), future: [], ...(selection !== undefined ? { selection } : {}) });
      schedule();
    },
    beginGesture: () => {
      gestureBase = get().doc;
    },
    preview: (next) => set({ doc: next }),
    endGesture: () => {
      const base = gestureBase;
      gestureBase = null;
      const { doc, past } = get();
      if (!base || !doc || base === doc) return;
      set({ past: [...past, base].slice(-HISTORY), future: [] });
      schedule();
    },
    undo: () => {
      const { doc, past, future, selection } = get();
      if (!doc || !past.length) return;
      const prev = past[past.length - 1];
      set({ doc: prev, past: past.slice(0, -1), future: [doc, ...future], selection: keep(prev, selection) });
      schedule();
    },
    redo: () => {
      const { doc, past, future, selection } = get();
      if (!doc || !future.length) return;
      const next = future[0];
      set({ doc: next, past: [...past, doc], future: future.slice(1), selection: keep(next, selection) });
      schedule();
    },
    select: (id) => set({ selection: id }),
  };
});
