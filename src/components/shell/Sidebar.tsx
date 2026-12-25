"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Command, Plus } from "lucide-react";
import { CURRENT_PHASE, MODULE_GROUPS, MODULES, moduleForPath } from "@/config/modules";
import { storageEstimate } from "@/lib/db";
import { cx, formatBytes } from "@/lib/format";
import { useAssets } from "@/stores/assets";
import { useUI } from "@/stores/ui";
import { Kbd, Meter } from "@/components/ui";

export function BrandMark({ className }: { className?: string }) {
  return (
    <div className={cx("flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 28 28" className="size-7" aria-hidden>
        <rect x="1" y="1" width="26" height="26" rx="8" fill="var(--color-ink-800)" stroke="var(--color-ink-600)" />
        <path d="M9 7v14M9 14l7-7M11.5 12.5 18 21" stroke="var(--color-ink-100)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <circle cx="20" cy="9" r="2.6" fill="var(--color-ember-500)" />
      </svg>
      <div className="leading-none">
        <div className="text-[15px] font-semibold tracking-tight text-ink-50">Kiln</div>
        <div className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.2em] text-ink-400">Studio</div>
      </div>
    </div>
  );
}

function StorageFooter() {
  const assetCount = useAssets((s) => s.assets.length);
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  useEffect(() => {
    storageEstimate().then((e) => e && setEst(e)).catch(() => undefined);
  }, [assetCount]);
  return (
    <Link href="/settings#storage" className="block rounded-xl border border-ink-800 bg-ink-900 p-3 transition-colors hover:border-ink-700">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-medium text-ink-300">Local storage</span>
        <span className="font-mono text-ink-400">{est ? formatBytes(est.usage) : "—"}</span>
      </div>
      <Meter className="mt-2" value={est?.usage ?? 0} max={est?.quota || 1} label="Browser storage used" />
      <div className="mt-2 font-mono text-[10px] text-ink-500">{est ? `of ${formatBytes(est.quota)} available to this site` : "Measuring…"}</div>
    </Link>
  );
}

/** Reads the URL, so it must sit inside <Suspense> (Cache Components). */
function ActiveNavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return <NavList activeId={moduleForPath(pathname)?.id ?? null} onNavigate={onNavigate} />;
}

function NavList({ activeId, onNavigate }: { activeId: string | null; onNavigate?: () => void }) {
  return (
    <nav aria-label="Studio" className="mt-4 flex-1 overflow-y-auto px-3 pb-4">
      {MODULE_GROUPS.map((group) => (
        <div key={group} className="mb-4">
          <div className="px-2 pb-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-ink-500">{group}</div>
          <ul className="space-y-px">
            {MODULES.filter((m) => m.group === group).map((m) => {
              const isActive = activeId === m.id;
              const pending = m.phase > CURRENT_PHASE;
              return (
                <li key={m.id}>
                  <Link
                    href={m.href}
                    onClick={onNavigate}
                    aria-current={isActive ? "page" : undefined}
                    className={cx(
                      "group relative flex h-8 items-center gap-2.5 rounded-lg px-2 text-[13px] transition-colors",
                      isActive ? "bg-ink-800 text-ink-50" : "text-ink-300 hover:bg-ink-850 hover:text-ink-100",
                    )}
                  >
                    {isActive && <span className="absolute -left-3 top-1.5 h-5 w-[3px] rounded-r bg-ember-500" />}
                    <m.icon className={cx("size-[15px] shrink-0", isActive ? "text-ember-400" : "text-ink-400 group-hover:text-ink-200")} />
                    <span className="flex-1 truncate">{m.label}</span>
                    {pending && (
                      <span title={`Arrives in phase ${m.phase}`} className="font-mono text-[9.5px] text-ink-500">
                        P{m.phase}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const setNewProjectOpen = useUI((s) => s.setNewProjectOpen);
  const setPaletteOpen = useUI((s) => s.setPaletteOpen);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 pb-4 pt-5">
        <BrandMark />
      </div>

      <div className="space-y-2 px-3">
        <button
          type="button"
          onClick={() => { setNewProjectOpen(true); onNavigate?.(); }}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-[10px] bg-ember-500 text-[13px] font-semibold text-ink-950 transition-colors hover:bg-ember-400"
        >
          <Plus className="size-4" /> New project
        </button>
        <button
          type="button"
          onClick={() => { setPaletteOpen(true); onNavigate?.(); }}
          className="flex h-9 w-full items-center gap-2 rounded-[10px] border border-ink-800 bg-ink-900 px-3 text-[13px] text-ink-400 transition-colors hover:border-ink-700 hover:text-ink-200"
        >
          <Command className="size-3.5" />
          <span className="flex-1 text-left">Jump to…</span>
          <Kbd>Ctrl K</Kbd>
        </button>
      </div>

      <Suspense fallback={<NavList activeId={null} onNavigate={onNavigate} />}>
        <ActiveNavList onNavigate={onNavigate} />
      </Suspense>

      <div className="border-t border-ink-800 p-3">
        <StorageFooter />
      </div>
    </div>
  );
}
