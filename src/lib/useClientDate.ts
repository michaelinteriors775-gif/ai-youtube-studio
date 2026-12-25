"use client";

import { useSyncExternalStore } from "react";

/**
 * Current date on the client, `null` during prerender and hydration.
 * Cache Components forbids reading the clock while prerendering, and the
 * user's local date is what matters for scheduling anyway.
 * Refreshes once a minute so "today" rolls over at midnight.
 */
let cached: Date | null = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function getSnapshot(): Date {
  if (!cached) cached = new Date();
  return cached;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  timer ??= setInterval(() => {
    cached = new Date();
    listeners.forEach((l) => l());
  }, 60_000);
  return () => {
    listeners.delete(cb);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function useClientDate(): Date | null {
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}
