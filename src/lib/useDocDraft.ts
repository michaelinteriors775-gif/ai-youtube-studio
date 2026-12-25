"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type SaveState = "saved" | "dirty" | "saving" | "error";

/**
 * Local editing copy of a document stored on a project, saved with a debounce.
 * - Edits are written after `delay` ms of inactivity, on `flush()`, and when the
 *   component unmounts or its route is hidden.
 * - Changes made elsewhere (assistant actions, snapshot restore, another
 *   panel) are picked up when there are no unsaved local edits.
 */
export function useDocDraft<T extends { updatedAt: number }>(external: T, persist: (doc: T) => Promise<void>, delay = 700) {
  const [doc, setDoc] = useState<T>(external);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const current = useRef<T>(external);
  const pending = useRef<T | null>(null);
  const lastWritten = useRef<number>(external.updatedAt);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const persistRef = useRef(persist);

  useEffect(() => {
    persistRef.current = persist;
  }, [persist]);

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const value = pending.current;
    if (!value) return;
    pending.current = null;
    lastWritten.current = value.updatedAt;
    setSaveState("saving");
    try {
      await persistRef.current(value);
      setSaveState(pending.current ? "dirty" : "saved");
    } catch {
      // Keep the edit so the next change or flush retries it.
      pending.current ??= value;
      setSaveState("error");
    }
  }, []);

  const update = useCallback(
    (fn: (prev: T) => T, opts: { immediate?: boolean } = {}) => {
      const next = { ...fn(current.current), updatedAt: Date.now() };
      current.current = next;
      pending.current = next;
      setDoc(next);
      setSaveState("dirty");
      if (timer.current) clearTimeout(timer.current);
      if (opts.immediate) void flush();
      else timer.current = setTimeout(() => void flush(), delay);
    },
    [delay, flush],
  );

  // Adopt external changes when nothing local is waiting to be saved.
  useEffect(() => {
    if (pending.current || external.updatedAt === lastWritten.current) return;
    lastWritten.current = external.updatedAt;
    current.current = external;
    setDoc(external);
  }, [external.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Save when unmounted or hidden.
  useEffect(
    () => () => {
      void flush();
    },
    [flush],
  );

  return { doc, update, flush, saveState };
}
