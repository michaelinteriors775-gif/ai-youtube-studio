"use client";

import Link from "next/link";
import { Film, KeyRound } from "lucide-react";
import { useSyncExternalStore } from "react";
import { costLabel, StatusDot } from "@/components/settings/IntegrationsPanel";
import { Badge, Spinner } from "@/components/ui";
import { useAssetBlob, useObjectUrl } from "@/components/ui/media";
import { cx } from "@/lib/format";
import { canRenderMotion } from "@/lib/video/motion";
import { VIDEO_PROVIDER_NAMES } from "@/lib/video/protocol";
import { useVideoProviders } from "@/lib/video/useVideoProviders";

const noopSubscribe = () => () => undefined;

/** Whether this browser can render pan & zoom clips (false during server render). */
export function useCanRenderMotion(): boolean {
  return useSyncExternalStore(noopSubscribe, canRenderMotion, () => false);
}

/** A video asset from the library, played from IndexedDB. */
export function AssetVideo({ assetId, label, className, controls = true }: { assetId: string | null | undefined; label: string; className?: string; controls?: boolean }) {
  const { blob, loading, error } = useAssetBlob(assetId);
  const url = useObjectUrl(blob);
  if (!assetId) return null;
  if (loading || (!url && !error))
    return (
      <div className={cx("flex items-center justify-center bg-ink-850", className)}>
        <Spinner className="size-4" />
      </div>
    );
  if (error || !url)
    return (
      <div className={cx("flex flex-col items-center justify-center gap-1 bg-ink-850 text-[11px] text-ink-500", className)}>
        <Film className="size-4" />
        Deleted
      </div>
    );
  return <video src={url} controls={controls} muted={!controls} playsInline preload="metadata" aria-label={label} className={cx("bg-black object-contain", className)} />;
}

export function VideoStatus({ className }: { className?: string }) {
  const { configured, loading } = useVideoProviders();
  const local = useCanRenderMotion();
  if (loading)
    return (
      <span className={cx("inline-flex h-8 items-center gap-2 text-[12px] text-ink-400", className)}>
        <Spinner className="size-3.5" /> Checking providers…
      </span>
    );
  return (
    <span className={cx("inline-flex h-8 flex-wrap items-center gap-2 rounded-lg border border-ink-700 bg-ink-850 px-2.5 text-[12px] text-ink-200", className)}>
      <StatusDot ok={local} /> Pan &amp; zoom {local ? "· free" : "unavailable in this browser"}
      <span className="text-ink-600">|</span>
      {configured.length ? (
        <>
          <StatusDot ok /> AI: {configured.map((id) => VIDEO_PROVIDER_NAMES[id]).join(" · ")}
        </>
      ) : (
        <Link href="/settings#integrations" className="inline-flex items-center gap-1 text-amber-400 hover:underline">
          <KeyRound className="size-3" /> Set up AI video
        </Link>
      )}
    </span>
  );
}

/** Explains the AI video options when none is configured. Pan & zoom keeps working. */
export function VideoSetupNotice({ className }: { className?: string }) {
  const { providers } = useVideoProviders();
  const list = (providers ?? []).filter((p) => p.id === "fal" || p.id === "replicate");
  return (
    <div className={cx("rounded-xl border border-ink-700 bg-ink-900 p-4 text-[12.5px] leading-relaxed text-ink-300", className)}>
      <p className="text-[13.5px] font-semibold text-ink-100">AI video is not set up</p>
      <p className="mt-1">
        Free pan &amp; zoom clips work without any key. To animate subjects (people walking, water flowing), add a key for an AI video provider. These are paid and billed per
        second of video; the studio shows an estimate before each clip.
      </p>
      <ul className="mt-2 space-y-1">
        {list.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-ink-200">{p.name}</span>
            <Badge tone={costLabel[p.cost].tone}>{costLabel[p.cost].label}</Badge>
            <span className="font-mono text-[11px] text-ink-400">{p.env.join(" + ")}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11.5px] text-ink-500">OpenAI&apos;s video API (Sora) was shut down on 24 Sep 2026, so it isn&apos;t offered.</p>
      <Link href="/settings#integrations" className="mt-2 inline-block font-medium text-ember-400 hover:underline">
        Setup instructions →
      </Link>
    </div>
  );
}

export const usd = (n: number) => `$${n.toFixed(2)}`;
