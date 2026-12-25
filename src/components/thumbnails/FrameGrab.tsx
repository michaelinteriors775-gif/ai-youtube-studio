"use client";

import { useRef, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { useAssetBlob, useObjectUrl } from "@/components/ui/media";
import { formatDuration } from "@/lib/format";
import type { Asset } from "@/lib/types";
import { useAssets } from "@/stores/assets";
import { toast } from "@/stores/toasts";

/** Pick a moment in a video and save that frame as an image asset. */
export function FrameGrab({ asset, onClose, onSaved }: { asset: Asset | null; onClose: () => void; onSaved: (assetId: string) => void }) {
  const { blob } = useAssetBlob(asset?.id);
  const url = useObjectUrl(blob);
  const video = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const v = video.current;
    if (!v || !asset || !v.videoWidth) return;
    setSaving(true);
    try {
      const c = document.createElement("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext("2d")!.drawImage(v, 0, 0);
      const png = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
      if (!png) throw new Error("Couldn't capture this frame.");
      const created = await useAssets.getState().addGenerated(png, {
        name: `${asset.name} — frame at ${formatDuration(v.currentTime)}`,
        projectId: asset.projectId,
        tags: ["frame"],
        ...(asset.license ? { license: asset.license } : {}),
      });
      onSaved(created.id);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save the frame.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={!!asset}
      onClose={onClose}
      size="lg"
      title="Use a frame from a video"
      description="Scrub to the moment you want; the frame is saved to the library at the video's full resolution."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={saving} disabled={!url}>
            Use this frame
          </Button>
        </>
      }
    >
      {url ? (
        <div className="space-y-2">
          <video ref={video} src={url} muted playsInline preload="auto" className="aspect-video w-full rounded-lg bg-black" onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onSeeked={(e) => setTime(e.currentTarget.currentTime)} />
          <label className="block text-[12.5px] text-ink-300">
            Position: <span className="font-mono text-ink-100">{formatDuration(time)}</span>
            <input
              type="range"
              min={0}
              max={asset?.duration ?? 0}
              step={1 / 30}
              value={time}
              onChange={(e) => {
                const t = Number(e.target.value);
                setTime(t);
                if (video.current) video.current.currentTime = t;
              }}
              className="mt-1 block w-full accent-[var(--color-ember-500)]"
            />
          </label>
        </div>
      ) : (
        <div className="aspect-video w-full animate-pulse rounded-lg bg-ink-850" />
      )}
    </Dialog>
  );
}
