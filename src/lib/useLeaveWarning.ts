"use client";

import { useEffect } from "react";

/**
 * Asks the browser to confirm before the tab is closed or reloaded while
 * `active` is true, for work that only runs in this tab (imports, exports,
 * uploads). Browsers show their own wording.
 */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}
