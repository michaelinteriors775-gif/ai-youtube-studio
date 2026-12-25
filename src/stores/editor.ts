"use client";

import { create } from "zustand";
import type { TimelineDoc } from "@/lib/editor/model";
import { useProjects } from "./projects";

const HISTORY = 100;
const SAVE_DELAY = 600;

export type SaveState = "saved" | "pending" | "saving" | "error";

interface EditorState {
  projectId: string | null;
  doc: TimelineDoc | null;
  past: TimelineDoc[];
  future: TimelineDoc[];
  selection: string[];
  playhead: number;
  /** Pixels per second. */
  zoom: number;
  snapping: boolean;
  save: SaveState;
  open: (projectId: string, doc: TimelineDoc | null) => void;
  /** Saves now (when leaving the page). */
  flush: () => Promise<void>;
  close: () => Promise<void>;
  /** A finished edit: goes on the undo stack and is saved. */
  commit: (next: TimelineDoc, selection?: string[]) => void;
  /** Drag in progress: changes the document without history; `endGesture` records it once. */
  beginGesture: () => void;
  preview: (next: TimelineDoc) => void;
  endGesture: () => void;
  undo: () => void;
  redo: () => void;
  select: (ids: string[]) => void;
  setPlayhead: (t: number) => void;
  setZoom: (z: number) => void;
  setSnapping: (on: boolean) => void;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let gestureBase: TimelineDoc | null = null;

export const ZOOM_MIN = 8;
export const ZOOM_MAX = 400;

export const useEditor = create<EditorState>((set, get) => {
  const persist = async () => {
    timer = null;
    const { projectId, doc } = get();
    if (!projectId || !doc) return;
    set({ save: "saving" });
    try {
      await useProjects.getState().update(projectId, { timeline: doc });
      // A newer edit may have arrived while saving.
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

  return {
    projectId: null,
    doc: null,
    past: [],
    future: [],
    selection: [],
    playhead: 0,
    zoom: 60,
    snapping: true,
    save: "saved",

    open: (projectId, doc) => {
      if (timer) clearTimeout(timer);
      timer = null;
      gestureBase = null;
      set({ projectId, doc, past: [], future: [], selection: [], playhead: 0, save: "saved" });
    },

    flush: async () => {
      if (!timer) return;
      clearTimeout(timer);
      await persist();
    },

    close: async () => {
      await get().flush();
      set({ projectId: null, doc: null, past: [], future: [], selection: [] });
    },

    commit: (next, selection) => {
      const { doc, past } = get();
      if (!doc || next === doc) return;
      set({ doc: next, past: [...past, doc].slice(-HISTORY), future: [], ...(selection ? { selection } : {}) });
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
      const { doc, past, future } = get();
      if (!doc || !past.length) return;
      const prev = past[past.length - 1];
      const ids = new Set(prev.clips.map((c) => c.id));
      set({ doc: prev, past: past.slice(0, -1), future: [doc, ...future], selection: get().selection.filter((id) => ids.has(id)) });
      schedule();
    },

    redo: () => {
      const { doc, past, future } = get();
      if (!doc || !future.length) return;
      const next = future[0];
      const ids = new Set(next.clips.map((c) => c.id));
      set({ doc: next, past: [...past, doc], future: future.slice(1), selection: get().selection.filter((id) => ids.has(id)) });
      schedule();
    },

    select: (ids) => set({ selection: ids }),
    setPlayhead: (t) => set({ playhead: Math.max(0, t) }),
    setZoom: (z) => set({ zoom: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) }),
    setSnapping: (on) => set({ snapping: on }),
  };
});
