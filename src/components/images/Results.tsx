"use client";

import { AlertTriangle, Copy, Download, ImageIcon, RefreshCw, Square, Trash2, UserRound } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Dialog, EmptyState, Select, Spinner } from "@/components/ui";
import { assetRepo } from "@/lib/db";
import { downloadBlob, safeFilename } from "@/lib/download";
import { cx, formatBytes, formatRelative } from "@/lib/format";
import { IMAGE_PROVIDER_NAMES, imageModel } from "@/lib/images/protocol";
import { stylePreset } from "@/lib/images/styles";
import type { Asset, Character, ImageJob, Scene } from "@/lib/types";
import { useAssets } from "@/stores/assets";
import { useImageJobs } from "@/stores/imageJobs";
import { toast } from "@/stores/toasts";
import { AssetImage } from "./shared";

const STATUS: Record<ImageJob["status"], { label: string; tone: "neutral" | "sage" | "amber" | "rose" }> = {
  running: { label: "Generating", tone: "amber" },
  done: { label: "Done", tone: "sage" },
  failed: { label: "Failed", tone: "rose" },
  canceled: { label: "Cancelled", tone: "neutral" },
};

export function JobList({ jobs, now, sceneTitle, onOpen, onReuse, onRerun }: { jobs: ImageJob[]; now: number; sceneTitle: (id: string | null) => string | null; onOpen: (assetId: string, job: ImageJob) => void; onReuse: (job: ImageJob) => void; onRerun: (job: ImageJob) => void }) {
  const cancel = useImageJobs((s) => s.cancel);
  const remove = useImageJobs((s) => s.remove);
  const [removing, setRemoving] = useState<ImageJob | null>(null);

  if (!jobs.length)
    return <EmptyState icon={<ImageIcon className="size-5" />} title="No images yet" description="Write a prompt and press Generate. Every result is saved to the Asset Library in this project." />;

  return (
    <>
      <ul className="space-y-4">
        {jobs.map((job) => {
          const m = imageModel(job.model);
          const st = STATUS[job.status];
          const pending = job.status === "running" ? Math.max(0, job.count - job.assetIds.length) : 0;
          const scene = sceneTitle(job.sceneId);
          return (
            <li key={job.id} className="rounded-[var(--radius-panel)] border border-ink-800 bg-ink-900 p-3.5">
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-400">
                <Badge tone={st.tone}>{st.label}</Badge>
                <span className="text-ink-200">{m?.label ?? job.model}</span>
                <span>· {IMAGE_PROVIDER_NAMES[job.provider]}</span>
                {job.style !== "none" && <span>· {stylePreset(job.style).label}</span>}
                <span>· {m && !m.aspects ? "fixed size" : job.aspect}</span>
                {job.seed !== null && <span className="font-mono">· seed {job.seed}</span>}
                {scene && <Badge tone="azure">{scene}</Badge>}
                <span className="ml-auto font-mono text-[11px]">{formatRelative(job.createdAt, now)}</span>
              </div>
              <p className="mt-1.5 line-clamp-2 text-[13px] text-ink-200" title={job.prompt}>
                {job.prompt}
              </p>
              {(job.assetIds.length > 0 || pending > 0) && (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {job.assetIds.map((id, i) => (
                    <button key={id} type="button" onClick={() => onOpen(id, job)} className="overflow-hidden rounded-lg border border-ink-800 hover:border-ember-500 focus-visible:border-ember-500" aria-label={`Open image ${i + 1}`}>
                      <AssetImage assetId={id} alt={`Result ${i + 1}: ${job.prompt.slice(0, 80)}`} className="aspect-square w-full" />
                    </button>
                  ))}
                  {Array.from({ length: pending }, (_, i) => (
                    <div key={`p${i}`} className="flex aspect-square items-center justify-center rounded-lg border border-dashed border-ink-700 bg-ink-850">
                      <Spinner className="size-5" />
                    </div>
                  ))}
                </div>
              )}
              {job.error && (
                <p role={job.status === "failed" ? "alert" : undefined} className={cx("mt-2 flex items-start gap-1.5 text-[12px]", job.status === "failed" ? "text-rose-400" : "text-amber-400")}>
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    {job.status === "done" ? `${job.assetIds.length} of ${job.count} made. ` : ""}
                    {job.error}
                  </span>
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-1">
                {job.status === "running" ? (
                  <Button size="sm" variant="ghost" icon={<Square className="size-3.5" />} onClick={() => void cancel(job.id)}>
                    Cancel
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" icon={<RefreshCw className="size-3.5" />} onClick={() => onRerun(job)} title="Same settings, new random seed">
                    More like this
                  </Button>
                )}
                <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => onReuse(job)}>
                  Reuse settings
                </Button>
                <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => setRemoving(job)} className="ml-auto">
                  Remove
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        size="sm"
        title="Remove from history?"
        description={removing?.assetIds.length ? `Its ${removing.assetIds.length} image${removing.assetIds.length === 1 ? " is" : "s are"} in the Asset Library. Keep ${removing.assetIds.length === 1 ? "it" : "them"} there, or delete ${removing.assetIds.length === 1 ? "it" : "them"} too?` : "This entry has no images."}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            {!!removing?.assetIds.length && (
              <Button
                variant="danger"
                onClick={() => {
                  const j = removing;
                  setRemoving(null);
                  void remove(j.id, true).then(() => toast("Removed, and its images deleted.", "success"));
                }}
              >
                Delete images too
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() => {
                const j = removing!;
                setRemoving(null);
                void remove(j.id, false);
              }}
            >
              {removing?.assetIds.length ? "Keep images" : "Remove"}
            </Button>
          </>
        }
      />
    </>
  );
}

export function ImageViewer({
  open,
  assetId,
  job,
  scenes,
  characters,
  sceneLabel,
  canUseAsInput,
  onClose,
  onUseForScene,
  onSetReference,
  onUseAsInput,
  onDeleted,
}: {
  open: boolean;
  assetId: string | null;
  job: ImageJob | null;
  scenes: Scene[];
  characters: Character[];
  sceneLabel: (s: Scene) => string;
  canUseAsInput: boolean;
  onClose: () => void;
  onUseForScene: (sceneId: string, assetId: string) => void;
  onSetReference: (characterId: string, assetId: string) => void;
  onUseAsInput: (assetId: string) => void;
  onDeleted: (assetId: string) => void;
}) {
  const asset = useAssets((s) => s.assets.find((a) => a.id === assetId)) as Asset | undefined;
  const removeAssets = useAssets((s) => s.remove);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const download = async () => {
    if (!asset) return;
    const blob = await assetRepo.getBlob(asset.id);
    if (!blob) return toast("The file is missing from this browser’s storage.", "error");
    const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
    downloadBlob(blob, `${safeFilename(asset.name)}.${ext}`);
  };

  return (
    <>
      <Dialog open={open && !confirmDelete} onClose={onClose} size="lg" title={asset?.name ?? "Image"} description={asset ? `${asset.width && asset.height ? `${asset.width}×${asset.height} · ` : ""}${formatBytes(asset.size)}${job ? ` · ${imageModel(job.model)?.label ?? job.model}` : ""}` : "This image was deleted from the library."}>
        {assetId && <AssetImage assetId={assetId} alt={asset?.name ?? "Generated image"} fit="contain" className="max-h-[55vh] w-full rounded-lg" />}
        {asset && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {scenes.length > 0 && (
              <label className="text-[12.5px] text-ink-300">
                Use for a storyboard scene
                <Select
                  className="mt-1"
                  value=""
                  onChange={(e) => {
                    if (!e.target.value) return;
                    onUseForScene(e.target.value, asset.id);
                  }}
                >
                  <option value="">Choose a scene…</option>
                  {scenes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {sceneLabel(s)}
                      {s.imageAssetId === asset.id ? " ✓" : ""}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            {characters.length > 0 && (
              <label className="text-[12.5px] text-ink-300">
                <span className="inline-flex items-center gap-1">
                  <UserRound className="size-3.5" /> Make it a character’s reference
                </span>
                <Select
                  className="mt-1"
                  value=""
                  onChange={(e) => {
                    if (!e.target.value) return;
                    onSetReference(e.target.value, asset.id);
                  }}
                >
                  <option value="">Choose a character…</option>
                  {characters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.referenceAssetId === asset.id ? " ✓" : ""}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </div>
        )}
        {asset && (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-ink-800 pt-4">
            <Button variant="secondary" icon={<Download className="size-3.5" />} onClick={() => void download()}>
              Download
            </Button>
            <Button variant="secondary" disabled={!canUseAsInput} title={canUseAsInput ? undefined : "The selected model doesn’t take input images"} onClick={() => onUseAsInput(asset.id)}>
              Use as input image
            </Button>
            <Button variant="ghost" icon={<Trash2 className="size-3.5" />} className="ml-auto" onClick={() => setConfirmDelete(true)}>
              Delete image
            </Button>
          </div>
        )}
      </Dialog>
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        size="sm"
        title="Delete this image?"
        description="It is removed from the Asset Library and from every scene, character and thumbnail that uses it. This can’t be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (asset) void removeAssets([asset.id]).then(() => onDeleted(asset.id));
                setConfirmDelete(false);
                onClose();
              }}
            >
              Delete
            </Button>
          </>
        }
      />
    </>
  );
}
