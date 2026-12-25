"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Menu, X } from "lucide-react";
import { ProjectFormDialog } from "@/components/projects/ProjectFormDialog";
import { Toaster } from "@/components/ui/Toaster";
import { IconButton } from "@/components/ui";
import { useLeaveWarning } from "@/lib/useLeaveWarning";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { useUI } from "@/stores/ui";
import { CommandPalette } from "./CommandPalette";
import { BrandMark, SidebarNav } from "./Sidebar";

/** Closes the mobile drawer on navigation. Reads the URL, so it lives in <Suspense>. */
function CloseNavOnRouteChange() {
  const pathname = usePathname();
  const setNavOpen = useUI((s) => s.setNavOpen);
  useEffect(() => setNavOpen(false), [pathname, setNavOpen]);
  return null;
}

/** Loads local data once and renders the persistent studio chrome. */
export function AppShell({ children }: { children: ReactNode }) {
  const loadProjects = useProjects((s) => s.load);
  const loadAssets = useAssets((s) => s.load);
  const { navOpen, setNavOpen, newProjectOpen, setNewProjectOpen } = useUI();
  useLeaveWarning(useAssets((s) => s.imports.some((j) => j.status !== "done" && j.status !== "error")));

  useEffect(() => {
    void loadProjects();
    void loadAssets();
  }, [loadProjects, loadAssets]);

  return (
    <div className="flex min-h-dvh">
      <Suspense fallback={null}>
        <CloseNavOnRouteChange />
      </Suspense>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-ink-800 focus:px-3 focus:py-2">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 border-r border-ink-800 bg-ink-950 lg:block">
        <SidebarNav />
      </aside>

      {/* Mobile / tablet drawer */}
      <AnimatePresence>
        {navOpen && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-black/60 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setNavOpen(false)} />
            <motion.aside
              className="fixed inset-y-0 left-0 z-50 w-[280px] border-r border-ink-800 bg-ink-950 lg:hidden"
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: "tween", duration: 0.2 }}
              aria-label="Navigation"
            >
              <IconButton label="Close navigation" onClick={() => setNavOpen(false)} className="absolute right-3 top-5">
                <X className="size-4" />
              </IconButton>
              <SidebarNav onNavigate={() => setNavOpen(false)} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink-800 bg-ink-950/90 px-4 backdrop-blur lg:hidden">
          <IconButton label="Open navigation" onClick={() => setNavOpen(true)}>
            <Menu className="size-5" />
          </IconButton>
          <BrandMark />
        </header>
        <main id="main" className="min-w-0 flex-1">
          {children}
        </main>
      </div>

      <ProjectFormDialog open={newProjectOpen} onClose={() => setNewProjectOpen(false)} />
      <CommandPalette />
      <Toaster />
    </div>
  );
}
