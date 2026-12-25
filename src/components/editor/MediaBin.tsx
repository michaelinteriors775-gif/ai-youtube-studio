"use client";

import { Plus, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { AssetThumb } from "@/components/ui/media";
import { cx, formatDuration } from "@/lib/format";
import { addClips, addTrack, audioClip, visualClip, type TrackKind } from "@/lib/editor/model";
import { ACCEPTED_TYPES } from "@/lib/media/probe";
import type { Asset } from "@/lib/types";
import { useAssets } from "@/stores/assets";
import { useEditor } from "@/stores/editor";
import { toast } from "@/stores/toasts";
import { ASSET_MIME } from "./Timeline";

type Filter = "all" | "video" | "image" | "audio";

export function addAssetAtPlayhead(asset: Asset) {
  const { doc, playhead, commit } = useEditor.getState();
  if (!doc) return;
  const kind: TrackKind = asset.kind === "audio" ? "audio" : "visual";
  let next = doc;
  // Visual media goes on the top video track; audio on the first non-narration audio track.
  let track = kind === "visual" ? next.tracks.find((t) => t.kind === "visual") : (next.tracks.find((t) => t.kind === "audio" && t.role !== "narration") ?? null);
  if (!track) {
    next = addTrack(next, kind);
    track = kind === "visual" ? next.tracks.find((t) => t.kind === "visual")! : next.tracks.filter((t) => t.kind === "audio").at(-1)!;
  }
  const clip =
    asset.kind === "audio"
      ? audioClip({ trackId: track.id, source: { kind: "asset", id: asset.id }, start: playhead, duration: asset.duration ?? 5, label: asset.name })
      : visualClip({ trackId: track.id, assetId: asset.id, media: asset.kind === "video" ? "video" : "image", start: playhead, duration: asset.kind === "video" ? (asset.duration ?? 5) : 5 });
  commit(addClips(next, [clip]), [clip.id]);
}

export function MediaBin({ projectId }: { projectId: string }) {
  const assets = useAssets((s) => s.assets);
  const importFiles = useAssets((s) => s.importFiles);
  const [filter, setFilter] = useState<Filter>("all");
  const [scope, setScope] = useState<"project" | "all">("project");
  const fileRef = useRef<HTMLInputElement>(null);
  const list = useMemo(() => assets.filter((a) => (scope === "all" || a.projectId === projectId) && (filter === "all" || a.kind === filter)), [assets, scope, projectId, filter]);

  return (
    <div className="flex min-h-0 flex-col">
      <div className="mb-2 flex flex-wrap items-center gap-1">
        {(
          [
            ["all", "All"],
            ["video", "Video"],
            ["image", "Images"],
            ["audio", "Audio"],
          ] as [Filter, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={cx("rounded-md px-2 py-1 text-[12px]", filter === id ? "bg-ink-800 text-ink-50" : "text-ink-400 hover:text-ink-100")}>
            {label}
          </button>
        ))}
      </div>
      <label className="mb-2 flex items-center gap-2 text-[12px] text-ink-400">
        <input type="checkbox" checked={scope === "all"} onChange={(e) => setScope(e.target.checked ? "all" : "project")} className="size-3.5 accent-[var(--color-ember-500)]" />
        Include other projects&apos; media
      </label>
      <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
        {list.map((a) => (
          <li key={a.id} draggable onDragStart={(e) => e.dataTransfer.setData(ASSET_MIME, a.id)} className="flex cursor-grab items-center gap-2 rounded-lg border border-ink-800 bg-ink-950/40 p-1.5">
            <AssetThumb asset={a} className="h-10 w-16 shrink-0 rounded" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] text-ink-100" title={a.name}>
                {a.name}
              </p>
              <p className="text-[11px] text-ink-500">
                {a.kind}
                {a.duration ? ` · ${formatDuration(a.duration)}` : ""}
              </p>
            </div>
            <button type="button" aria-label={`Add ${a.name} at the playhead`} title="Add at playhead" onClick={() => addAssetAtPlayhead(a)} className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-300 hover:bg-ink-800 hover:text-ink-50">
              <Plus className="size-4" />
            </button>
          </li>
        ))}
        {!list.length && <li className="px-1 py-4 text-[12px] text-ink-500">No {filter === "all" ? "media" : filter === "image" ? "images" : filter} {scope === "project" ? "in this project yet" : "in the library"}.</li>}
      </ul>
      <input
        ref={fileRef}
        type="file"
        multiple
        accept={ACCEPTED_TYPES}
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) void importFiles(files, projectId).then(() => toast(`Imported ${files.length} file${files.length === 1 ? "" : "s"} into this project.`, "success"));
        }}
      />
      <button type="button" onClick={() => fileRef.current?.click()} className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-ink-700 py-2 text-[12.5px] text-ink-300 hover:border-ember-500 hover:text-ink-50">
        <Upload className="size-3.5" /> Import media
      </button>
    </div>
  );
}
