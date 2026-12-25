"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Download, Trash2, X } from "lucide-react";
import { LicenseFields } from "./LicenseFields";
import { Badge, Button, Dialog, Field, IconButton, Input, Select, Spinner } from "@/components/ui";
import { useAssetBlob, useObjectUrl, Waveform } from "@/components/ui/media";
import { downloadBlob } from "@/lib/download";
import { cx, formatBytes, formatDuration, formatRelative } from "@/lib/format";
import type { Asset } from "@/lib/types";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";

function extFor(a: Asset) {
  const fromMime = a.mime.split("/")[1]?.split(";")[0];
  return fromMime === "mpeg" ? "mp3" : fromMime === "quicktime" ? "mov" : fromMime === "svg+xml" ? "svg" : fromMime || "bin";
}

function Preview({ asset }: { asset: Asset }) {
  const { blob, loading, error } = useAssetBlob(asset.id);
  const url = useObjectUrl(blob);
  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);

  // Stop playback if the route gets hidden by Activity navigation.
  useLayoutEffect(() => {
    const el = mediaRef.current;
    return () => el?.pause();
  }, [url]);

  if (loading) return <div className="flex aspect-video items-center justify-center"><Spinner className="text-ink-400" /></div>;
  if (error || !url) return <div className="flex aspect-video items-center justify-center p-4 text-center text-[13px] text-rose-400">{error ?? "Preview unavailable"}</div>;

  if (asset.kind === "image") {
    // eslint-disable-next-line @next/next/no-img-element -- local object URL
    return <img src={url} alt={asset.name} className="checker max-h-[50vh] w-full object-contain" />;
  }
  if (asset.kind === "video") {
    return <video ref={mediaRef} src={url} controls playsInline className="max-h-[50vh] w-full bg-black" />;
  }
  return (
    <div className="space-y-3 p-4">
      {asset.waveform && <div className="h-20"><Waveform peaks={asset.waveform} /></div>}
      <audio ref={mediaRef} src={url} controls className="w-full" />
    </div>
  );
}

export function AssetInspector({ asset, onClose, onDeleted }: { asset: Asset; onClose: () => void; onDeleted?: () => void }) {
  const update = useAssets((s) => s.update);
  const remove = useAssets((s) => s.remove);
  const projects = useProjects((s) => s.projects);
  const [name, setName] = useState(asset.name);
  const [tagDraft, setTagDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { blob } = useAssetBlob(asset.id);

  const commitName = () => {
    const n = name.trim();
    if (n && n !== asset.name) void update(asset.id, { name: n });
    else setName(asset.name);
  };

  const addTag = () => {
    const t = tagDraft.trim().toLowerCase();
    if (t && !asset.tags.includes(t)) void update(asset.id, { tags: [...asset.tags, t] });
    setTagDraft("");
  };

  const meta: [string, string][] = [
    ["Type", asset.mime || asset.kind],
    ["Size", formatBytes(asset.size)],
    ...(asset.width ? ([["Dimensions", `${asset.width} × ${asset.height}`]] as [string, string][]) : []),
    ...(asset.duration != null ? ([["Duration", formatDuration(asset.duration)]] as [string, string][]) : []),
    ["Added", formatRelative(asset.createdAt)],
    ["Source", asset.source === "import" ? "Imported" : "Generated"],
  ];

  return (
    <aside aria-label="Asset details" className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-ink-800 px-4 py-3">
        <h2 className="text-[13px] font-semibold text-ink-100">Asset details</h2>
        <IconButton label="Close details" onClick={onClose}><X className="size-4" /></IconButton>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="border-b border-ink-800 bg-ink-950"><Preview asset={asset} /></div>
        <div className="space-y-5 p-4">
          <Field label="Name" htmlFor="asset-name">
            <Input id="asset-name" value={name} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => e.key === "Enter" && (e.currentTarget.blur())} />
          </Field>

          <Field label="Project" htmlFor="asset-project">
            <Select id="asset-project" value={asset.projectId ?? ""} onChange={(e) => void update(asset.id, { projectId: e.target.value || null })}>
              <option value="">Unassigned</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>

          <div className="space-y-1.5">
            <label htmlFor="asset-tag" className="block text-[13px] font-medium text-ink-200">Tags</label>
            {asset.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {asset.tags.map((t) => (
                  <button key={t} type="button" onClick={() => void update(asset.id, { tags: asset.tags.filter((x) => x !== t) })} className="group" aria-label={`Remove tag ${t}`}>
                    <Badge className="group-hover:border-rose-400/40">{t}<X className="size-3 opacity-50 group-hover:opacity-100" /></Badge>
                  </button>
                ))}
              </div>
            )}
            <Input id="asset-tag" value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(); } }} placeholder="Add a tag and press Enter" />
          </div>

          <section className="space-y-2 border-t border-ink-800 pt-4">
            <h3 className="text-[13px] font-medium text-ink-200">Licence</h3>
            <LicenseFields asset={asset} />
          </section>

          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12.5px]">
            {meta.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-400">{k}</dt>
                <dd className={cx("truncate text-right font-mono text-ink-200")}>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <div className="flex gap-2 border-t border-ink-800 p-4">
        <Button className="flex-1" icon={<Download className="size-4" />} disabled={!blob} onClick={() => blob && downloadBlob(blob, `${asset.name}.${extFor(asset)}`)}>Download</Button>
        <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setConfirmDelete(true)}>Delete</Button>
      </div>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        size="sm"
        title={`Delete “${asset.name}”?`}
        description="The file will be permanently removed from this browser's storage, and from any scene, character or thumbnail that uses it. Editor timelines that use it show it as missing. This cannot be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={async () => {
                await remove([asset.id]);
                setConfirmDelete(false);
                toast({ tone: "success", title: "Asset deleted" });
                onDeleted?.();
              }}
            >
              Delete permanently
            </Button>
          </>
        }
      />
    </aside>
  );
}
