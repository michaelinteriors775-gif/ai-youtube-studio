"use client";

import { create } from "zustand";

interface UIState {
  newProjectOpen: boolean;
  paletteOpen: boolean;
  navOpen: boolean;
  /** Set by "Import media" shortcuts; the Asset Library opens the file picker and clears it. */
  importRequested: boolean;
  setNewProjectOpen: (v: boolean) => void;
  setPaletteOpen: (v: boolean) => void;
  setNavOpen: (v: boolean) => void;
  setImportRequested: (v: boolean) => void;
}

export const useUI = create<UIState>((set) => ({
  newProjectOpen: false,
  paletteOpen: false,
  navOpen: false,
  importRequested: false,
  setNewProjectOpen: (v) => set({ newProjectOpen: v }),
  setPaletteOpen: (v) => set({ paletteOpen: v }),
  setNavOpen: (v) => set({ navOpen: v }),
  setImportRequested: (v) => set({ importRequested: v }),
}));
