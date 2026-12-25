"use client";

import { Check, Download } from "lucide-react";
import { useState } from "react";
import { Button, Dialog, Select } from "@/components/ui";
import { downloadBlob, safeFilename } from "@/lib/download";
import { formatBytes } from "@/lib/format";
import { THUMB_H, THUMB_MAX_BYTES, THUMB_W, imageRefs, type FontId, type ThumbnailDoc } from "@/lib/thumbnail/model";
import { drawThumbnail, type ImageSource } from "@/lib/thumbnail/render";
import type { Project } from "@/lib/types";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";

const SIZES = [
  { id: "720", w: 1280, h: 720, label: "1280 × 720 — under 2 MB", note: "Small enough for any upload route, including the YouTube API's 2 MB thumbnail limit." },
  { id: "1080", w: 1920, h: 1080, label: "1920 × 1080", note: "Sharper on large screens." },
  { id: "2160", w: 3840, h: 2160, label: "3840 × 2160 (YouTube's recommendation)", note: "YouTube Help recommends 3840 × 2160. Upload it in YouTube Studio; files can be several MB." },
] as const;

/** Renders the thumbnail to a file. JPEG quality steps down until it fits `cap`, if one is given. */
export async function renderThumbnail(doc: ThumbnailDoc, images: Map<string, ImageSource | "missing">, fonts: Record<FontId, string>, w: number, h: number, format: "jpeg" | "png", cap: number | null): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("This browser couldn't create a drawing surface.");
  drawThumbnail(ctx, doc, { scale: w / THUMB_W, images, fonts, placeholders: false });
  const encode = (type: string, q?: number) => new Promise<Blob | null>((r) => c.toBlob(r, type, q));
  if (format === "png") {
    const b = await encode("image/png");
    if (!b) throw new Error("Couldn't encode the image.");
    if (cap && b.size > cap) throw new Error(`The PNG is ${formatBytes(b.size)}, over the ${formatBytes(cap)} limit. Choose JPEG.`);
    return b;
  }
  for (const q of [0.92, 0.86, 0.8, 0.72, 0.64]) {
    const b = await encode("image/jpeg", q);
    if (!b) throw new Error("Couldn't encode the image.");
    if (!cap || b.size <= cap) return b;
  }
  throw new Error(`Even at lower quality the image is over ${formatBytes(cap ?? 0)}. Simplify busy areas (blur, noise) and try again.`);
}

export function ThumbExport({ open, onClose, project, doc, images, fonts }: { open: boolean; onClose: () => void; project: Project; doc: ThumbnailDoc; images: Map<string, ImageSource | "missing">; fonts: Record<FontId, string> | null }) {
  const [size, setSize] = useState<(typeof SIZES)[number]["id"]>("720");
  const [format, setFormat] = useState<"jpeg" | "png">("jpeg");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ blob: Blob; name: string; assetId: string } | null>(null);
  const spec = SIZES.find((s) => s.id === size)!;
  const missing = imageRefs(doc).filter((id) => images.get(id) === "missing").length;
  const unset = doc.layers.filter((l) => l.type === "image" && !l.assetId && !l.hidden).length;
  const ext = format === "png" ? "png" : "jpg";

  const close = () => {
    setResult(null);
    onClose();
  };

  const run = async () => {
    if (!fonts) return;
    setBusy(true);
    try {
      const blob = await renderThumbnail(doc, images, fonts, spec.w, spec.h, format, spec.id === "720" ? THUMB_MAX_BYTES : null);
      const name = `${project.name} — thumbnail ${spec.w}x${spec.h}.${ext}`;
      const asset = await useAssets.getState().addGenerated(blob, { name, projectId: project.id, tags: ["thumbnail"], license: { kind: "own", author: "", source: "Thumbnail Studio", attribution: "", notes: "Check the licences of the images used in it." } });
      await useProjects.getState().update(project.id, { thumbnailAssetId: asset.id });
      setResult({ blob, name, assetId: asset.id });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Export failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Export thumbnail"
      description="Renders the thumbnail on this device, saves it to the Asset Library and makes it this project's thumbnail."
      footer={
        result ? (
          <>
            <Button variant="ghost" onClick={close}>
              Close
            </Button>
            <Button variant="primary" icon={<Download className="size-3.5" />} onClick={() => downloadBlob(result.blob, safeFilename(result.name))}>
              Download
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void run()} loading={busy} disabled={!fonts}>
              Export
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-2 text-[13px] text-ink-200">
          <p className="flex items-center gap-2">
            <Check className="size-4 text-sage-400" /> Saved as “{result.name}” ({formatBytes(result.blob.size)}) and set as the project thumbnail.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <label className="block text-[12.5px] text-ink-300">
            Size
            <Select value={size} onChange={(e) => setSize(e.target.value as typeof size)} className="mt-1 h-9 text-[13px]">
              {SIZES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </label>
          <p className="text-[12px] text-ink-500">{spec.note}</p>
          <label className="block text-[12.5px] text-ink-300">
            Format
            <Select value={format} onChange={(e) => setFormat(e.target.value as "jpeg" | "png")} className="mt-1 h-9 text-[13px]">
              <option value="jpeg">JPEG (smaller)</option>
              <option value="png">PNG (lossless)</option>
            </Select>
          </label>
          {(missing > 0 || unset > 0) && (
            <p className="text-[12px] text-amber-400">
              {missing > 0 && `${missing} image${missing === 1 ? " is" : "s are"} no longer in the library. `}
              {unset > 0 && `${unset} image layer${unset === 1 ? " has" : "s have"} no picture. `}
              They are left out of the export.
            </p>
          )}
          <p className="text-[12px] text-ink-500">
            The design is {THUMB_W} × {THUMB_H} units and is rendered sharply at any size; imported pictures keep their own resolution.
          </p>
        </div>
      )}
    </Dialog>
  );
}
