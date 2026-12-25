"use client";

import Link from "next/link";
import { ImageOff, ImagePlus, KeyRound, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { costLabel, StatusDot } from "@/components/settings/IntegrationsPanel";
import { Badge, Button, Dialog, Spinner } from "@/components/ui";
import { AssetThumb, useAssetBlob, useObjectUrl } from "@/components/ui/media";
import { cx } from "@/lib/format";
import { IMAGE_PROVIDER_NAMES } from "@/lib/images/protocol";
import { useImageProviders } from "@/lib/images/useImageProviders";
import { useAssets } from "@/stores/assets";
import { toast } from "@/stores/toasts";

/** An image asset from the library, loaded from IndexedDB. */
export function AssetImage({ assetId, alt, className, fit = "cover" }: { assetId: string | null | undefined; alt: string; className?: string; fit?: "cover" | "contain" }) {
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
        <ImageOff className="size-4" />
        Deleted
      </div>
    );
  // eslint-disable-next-line @next/next/no-img-element -- local object URL, nothing for next/image to optimise
  return <img src={url} alt={alt} className={cx(fit === "cover" ? "object-cover" : "object-contain", "bg-ink-950", className)} />;
}

export function ImageStatus({ className }: { className?: string }) {
  const { configured, loading } = useImageProviders();
  if (loading)
    return (
      <span className={cx("inline-flex h-8 items-center gap-2 text-[12px] text-ink-400", className)}>
        <Spinner className="size-3.5" /> Checking providers…
      </span>
    );
  if (!configured.length)
    return (
      <Link href="/settings#integrations" className={cx("inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#4a3a17] bg-amber-900 px-2.5 text-[12px] font-medium text-amber-400 hover:brightness-110", className)}>
        <KeyRound className="size-3.5" /> Set up an image provider
      </Link>
    );
  return (
    <span className={cx("inline-flex h-8 items-center gap-2 rounded-lg border border-ink-700 bg-ink-850 px-2.5 text-[12px] text-ink-200", className)}>
      <StatusDot ok /> {configured.map((id) => IMAGE_PROVIDER_NAMES[id]).join(" · ")}
    </span>
  );
}

/** Shown when no image provider is configured. Lists the options with their cost. */
export function ImageSetupNotice({ className }: { className?: string }) {
  const { providers } = useImageProviders();
  const list = (providers ?? []).filter((p) => p.capabilities.includes("image"));
  return (
    <div className={cx("rounded-xl border border-[#4a3a17] bg-amber-900/60 p-4", className)}>
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-400" />
        <div className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-ink-300">
          <p className="text-[13.5px] font-semibold text-amber-400">Image generation needs a provider</p>
          <p className="mt-1">
            Generating is switched off until the server has a key for at least one image provider. Cloudflare Workers AI has a free daily allowance. You can still write prompts, pick
            scene images and character references from your library, and download images you already have.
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
          <Link href="/settings#integrations" className="mt-2 inline-block font-medium text-amber-400 hover:underline">
            Setup instructions →
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Pick an image (or a video clip) from the library, this project's first, or import a new one. */
export function ImagePickerDialog({ open, onClose, onPick, projectId, title, kind = "image" }: { open: boolean; onClose: () => void; onPick: (assetId: string) => void; projectId: string; title: string; kind?: "image" | "video" }) {
  const { assets, loaded, importFiles } = useAssets();
  const [scope, setScope] = useState<"project" | "all">("project");
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const images = useMemo(() => assets.filter((a) => a.kind === kind && (scope === "all" || a.projectId === projectId)), [assets, scope, projectId, kind]);

  const onFiles = async (files: FileList | null) => {
    const list = [...(files ?? [])].filter((f) => f.type.startsWith(`${kind}/`));
    if (!list.length) return;
    setImporting(true);
    try {
      const created = await importFiles(list, projectId);
      if (created[0]) onPick(created[0].id);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Import failed.", "error");
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={title}
      footer={
        <>
          <input ref={fileRef} type="file" accept={kind === "image" ? "image/png,image/jpeg,image/webp" : "video/mp4,video/webm,video/quicktime"} className="hidden" onChange={(e) => void onFiles(e.target.files)} />
          <Button variant="secondary" icon={<Upload className="size-3.5" />} loading={importing} onClick={() => fileRef.current?.click()}>
            {kind === "image" ? "Import image" : "Import video"}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <div className="mb-3 flex gap-1" role="tablist">
        {(["project", "all"] as const).map((s) => (
          <button key={s} type="button" role="tab" aria-selected={scope === s} onClick={() => setScope(s)} className={cx("rounded-md px-2.5 py-1 text-[12.5px]", scope === s ? "bg-ink-800 text-ink-50" : "text-ink-400 hover:text-ink-100")}>
            {s === "project" ? "This project" : "Whole library"}
          </button>
        ))}
      </div>
      {!loaded ? (
        <div className="h-32 animate-pulse rounded-lg bg-ink-850" />
      ) : images.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-10 text-center text-[13px] text-ink-400">
          <ImagePlus className="size-5" />
          No {kind === "image" ? "images" : "video clips"} {scope === "project" ? "in this project yet" : "in the library"}. Import one or generate one first.
        </div>
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {images.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => onPick(a.id)} className="group block w-full overflow-hidden rounded-lg border border-ink-800 text-left hover:border-ember-500 focus-visible:border-ember-500">
                {kind === "image" ? <AssetImage assetId={a.id} alt={a.name} className="aspect-square w-full" /> : <AssetThumb asset={a} className="aspect-video w-full" />}
                <span className="block truncate px-1.5 py-1 text-[11px] text-ink-400 group-hover:text-ink-100">{a.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
