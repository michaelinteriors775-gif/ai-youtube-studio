"use client";

import { useSyncExternalStore } from "react";

/**
 * Current time in ms, refreshed every second while `active`; 0 during server
 * render. Used for elapsed-time counters on running jobs.
 */
let cached = 0;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!timer) {
    cached = Date.now();
    timer = setInterval(() => {
      cached = Date.now();
      listeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    listeners.delete(cb);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

const idle = () => () => undefined;
const snapshot = () => (cached ||= Date.now());

export function useSecondTicker(active: boolean): number {
  return useSyncExternalStore(active ? subscribe : idle, snapshot, () => 0);
}
