"use client";

import { Check } from "lucide-react";
import { AssetThumb, KindIcon } from "@/components/ui/media";
import { cx, formatBytes, formatDuration } from "@/lib/format";
import type { Asset } from "@/lib/types";

export function AssetGrid({
  assets,
  selected,
  activeId,
  onOpen,
  onToggleSelect,
  projectName,
}: {
  assets: Asset[];
  selected: Set<string>;
  activeId?: string | null;
  onOpen: (a: Asset) => void;
  onToggleSelect: (a: Asset, range: boolean) => void;
  projectName?: (id: string | null) => string | null;
}) {
  return (
    <ul className="grid grid-cols-2 gap-3 @lg:grid-cols-3 @2xl:grid-cols-4 @5xl:grid-cols-5 @7xl:grid-cols-6">
      {assets.map((a) => {
        const isSel = selected.has(a.id);
        const pName = projectName?.(a.projectId);
        return (
          <li key={a.id} className="group relative">
            <button
              type="button"
              onClick={(e) => (e.shiftKey || e.metaKey || e.ctrlKey || selected.size > 0 ? onToggleSelect(a, e.shiftKey) : onOpen(a))}
              className={cx(
                "block w-full overflow-hidden rounded-xl border bg-ink-900 text-left transition-colors",
                isSel ? "border-ember-500" : activeId === a.id ? "border-ink-500" : "border-ink-800 hover:border-ink-600",
              )}
              aria-pressed={selected.size > 0 ? isSel : undefined}
              aria-label={`${a.name}, ${a.kind}`}
            >
              <AssetThumb asset={a} className="aspect-video" />
              <div className="px-2.5 py-2">
                <p className="truncate text-[12.5px] font-medium text-ink-100">{a.name}</p>
                <div className="mt-1 flex items-center gap-1.5 font-mono text-[10.5px] text-ink-500">
                  <KindIcon kind={a.kind} className="size-3" />
                  <span>{a.kind === "image" ? (a.width ? `${a.width}×${a.height}` : "image") : formatDuration(a.duration)}</span>
                  <span className="ml-auto">{formatBytes(a.size)}</span>
                </div>
                {pName !== undefined && <p className="mt-1 truncate text-[11px] text-ink-500">{pName ?? "Unassigned"}</p>}
              </div>
            </button>
            <button
              type="button"
              aria-label={isSel ? `Deselect ${a.name}` : `Select ${a.name}`}
              onClick={(e) => onToggleSelect(a, e.shiftKey)}
              className={cx(
                "absolute left-2 top-2 flex size-5 items-center justify-center rounded-md border transition-opacity",
                isSel ? "border-ember-500 bg-ember-500 text-ink-950 opacity-100" : "border-ink-400 bg-ink-950/70 text-transparent opacity-0 focus:opacity-100 group-hover:opacity-100",
              )}
            >
              <Check className="size-3.5" strokeWidth={3} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
