"use client";

import { create } from "zustand";

export type ToastTone = "neutral" | "success" | "error";

export interface Toast {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
  action?: { label: string; run: () => void };
}

interface ToastState {
  toasts: Toast[];
  push: (t: Omit<Toast, "id" | "tone"> & { tone?: ToastTone }) => void;
  dismiss: (id: number) => void;
}

let seq = 0;

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push: (t) => {
    const id = ++seq;
    const next: Toast = { tone: "neutral", ...t, id };
    set({ toasts: [...get().toasts, next].slice(-4) });
    setTimeout(() => get().dismiss(id), t.tone === "error" ? 8000 : 4500);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
}));

/** `toast("Saved", "success")` or `toast({ title, description, tone, action })`. */
export const toast = (t: Parameters<ToastState["push"]>[0] | string, tone?: ToastTone) =>
  useToasts.getState().push(typeof t === "string" ? { title: t, tone } : t);
