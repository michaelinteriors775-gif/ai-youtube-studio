"use client";

import { useEffect, useState } from "react";
import { AudioLines, Film, ImageIcon } from "lucide-react";
import { assetRepo } from "@/lib/db";
import { cx } from "@/lib/format";
import type { Asset } from "@/lib/types";

/**
 * Creates an object URL for a Blob and revokes it on change/unmount.
 * The URL is created inside the effect (not in render) so that when Next's
 * <Activity> hides and re-shows a route, the cleanup revokes it and the
 * re-run creates a fresh one.
 */
export function useObjectUrl(blob: Blob | undefined | null): string | null {
  const [state, setState] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    // Syncing to an external resource (an object URL) is the intended use of an effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState({ blob, url });
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return blob && state?.blob === blob ? state.url : null;
}

/** Loads the original file for an asset from IndexedDB. */
export function useAssetBlob(assetId: string | null | undefined): { blob: Blob | null; loading: boolean; error: string | null } {
  const [state, setState] = useState<{ id: string | null; blob: Blob | null; error: string | null }>({ id: null, blob: null, error: null });
  useEffect(() => {
    if (!assetId) return;
    let cancelled = false;
    assetRepo
      .getBlob(assetId)
      .then((b) => !cancelled && setState({ id: assetId, blob: b ?? null, error: b ? null : "The file for this asset is missing." }))
      .catch((e) => !cancelled && setState({ id: assetId, blob: null, error: e instanceof Error ? e.message : "Could not load file" }));
    return () => {
      cancelled = true;
    };
  }, [assetId]);
  const current = state.id === assetId;
  return { blob: current ? state.blob : null, loading: !!assetId && !current, error: current ? state.error : null };
}

export function Waveform({ peaks, className, color = "var(--color-ember-400)" }: { peaks: number[]; className?: string; color?: string }) {
  if (!peaks.length) return null;
  const w = peaks.length;
  return (
    <svg viewBox={`0 0 ${w} 100`} preserveAspectRatio="none" className={cx("h-full w-full", className)} aria-hidden>
      {peaks.map((p, i) => {
        const h = Math.max(2, p * 92);
        return <rect key={i} x={i + 0.15} width={0.7} y={50 - h / 2} height={h} fill={color} />;
      })}
    </svg>
  );
}

export function KindIcon({ kind, className }: { kind: Asset["kind"]; className?: string }) {
  const Icon = kind === "video" ? Film : kind === "audio" ? AudioLines : ImageIcon;
  return <Icon className={className} />;
}

/** Poster / waveform / icon preview for an asset tile. */
export function AssetThumb({ asset, className }: { asset: Asset; className?: string }) {
  const posterUrl = useObjectUrl(asset.poster);
  return (
    <div className={cx("relative overflow-hidden bg-ink-850", asset.kind === "image" && "checker", className)}>
      {posterUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- local object URL, not optimisable
        <img src={posterUrl} alt="" loading="lazy" decoding="async" className={cx("absolute inset-0 size-full", asset.kind === "image" ? "object-contain" : "object-cover")} draggable={false} />
      ) : asset.kind === "audio" && asset.waveform?.length ? (
        <div className="absolute inset-x-3 inset-y-5">
          <Waveform peaks={asset.waveform.filter((_, i) => i % 4 === 0)} />
        </div>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-ink-500">
          <KindIcon kind={asset.kind} className="size-6" />
        </div>
      )}
    </div>
  );
}
