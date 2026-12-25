"use client";

import { AlertTriangle, Copy, Download, Film, RefreshCw, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { AssetImage } from "@/components/images/shared";
import { Badge, Button, Dialog, EmptyState, Meter, Select } from "@/components/ui";
import { assetRepo } from "@/lib/db";
import { downloadBlob, safeFilename } from "@/lib/download";
import { cx, formatDuration, formatRelative } from "@/lib/format";
import type { Scene, VideoJob } from "@/lib/types";
import { useSecondTicker } from "@/lib/useSecondTicker";
import { MOTION_MOVES } from "@/lib/video/motion";
import { VIDEO_PROVIDER_NAMES, videoModel } from "@/lib/video/protocol";
import { useAssets } from "@/stores/assets";
import { useVideoJobs } from "@/stores/videoJobs";
import { toast } from "@/stores/toasts";
import { AssetVideo, usd } from "./shared";

const STATUS: Record<VideoJob["status"], { label: string; tone: "neutral" | "sage" | "amber" | "rose" }> = {
  running: { label: "Working", tone: "amber" },
  done: { label: "Done", tone: "sage" },
  failed: { label: "Failed", tone: "rose" },
  canceled: { label: "Cancelled", tone: "neutral" },
};

export function jobTitle(job: VideoJob): string {
  if (job.provider === "local") return `Pan & zoom · ${MOTION_MOVES.find((m) => m.id === job.model)?.label ?? job.model}`;
  return `${videoModel(job.model)?.label ?? job.model} · ${VIDEO_PROVIDER_NAMES[job.provider]}`;
}

export function ClipList({
  jobs,
  now,
  scenes,
  sceneLabel,
  onUseForScene,
  onReuse,
  onRetry,
}: {
  jobs: VideoJob[];
  now: number;
  scenes: Scene[];
  sceneLabel: (s: Scene) => string;
  onUseForScene: (sceneId: string, assetId: string) => void;
  onReuse: (job: VideoJob) => void;
  onRetry: (job: VideoJob) => void;
}) {
  const { cancel, remove, progress } = useVideoJobs();
  const ticking = useSecondTicker(jobs.some((j) => j.status === "running"));
  const [removing, setRemoving] = useState<VideoJob | null>(null);

  if (!jobs.length) return <EmptyState icon={<Film className="size-5" />} title="No clips yet" description="Pick a start image and render a free pan & zoom, or generate an AI clip. Every clip is saved to the Asset Library in this project." />;

  return (
    <>
      <ul className="space-y-3">
        {jobs.map((job) => {
          const st = STATUS[job.status];
          const scene = job.sceneId ? scenes.find((s) => s.id === job.sceneId) : undefined;
          const p = progress[job.id];
          return (
            <li key={job.id} className="rounded-[var(--radius-panel)] border border-ink-800 bg-ink-900 p-3.5">
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="w-full shrink-0 sm:w-56">
                  {job.assetId ? (
                    <AssetVideo assetId={job.assetId} label={jobTitle(job)} className="aspect-video w-full rounded-lg" />
                  ) : job.imageAssetId ? (
                    <div className="relative">
                      <AssetImage assetId={job.imageAssetId} alt="Start image" className={cx("aspect-video w-full rounded-lg", job.status !== "running" && "opacity-50")} />
                    </div>
                  ) : (
                    <div className="flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-ink-700 text-ink-500">
                      <Film className="size-5" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-400">
                    <Badge tone={st.tone}>{st.label}</Badge>
                    <span className="text-ink-200">{jobTitle(job)}</span>
                    <span>
                      · {job.duration}s · {job.resolution.toLowerCase()}
                      {job.aspect ? ` · ${job.aspect}` : ""}
                      {job.audio ? " · sound" : ""}
                    </span>
                    {job.estimate !== null && <span>· est. {usd(job.estimate)}</span>}
                    {job.provider === "local" && <span>· free</span>}
                    {scene && <Badge tone="azure">{sceneLabel(scene)}</Badge>}
                    <span className="ml-auto font-mono text-[11px]">{formatRelative(job.createdAt, now)}</span>
                  </div>
                  {job.provider !== "local" && job.prompt && (
                    <p className="mt-1.5 line-clamp-2 text-[13px] text-ink-200" title={job.prompt}>
                      {job.prompt}
                    </p>
                  )}
                  {job.status === "running" &&
                    (job.provider === "local" ? (
                      <div className="mt-2">
                        <Meter value={p ?? 0} label="Render progress" />
                        <p className="mt-1 text-[11.5px] text-ink-400">{p === undefined ? "Waiting for the previous render…" : `Rendering on this device · ${Math.round(p * 100)}%`}</p>
                      </div>
                    ) : (
                      <p className="mt-2 text-[12px] text-ink-400">
                        {job.remote ? "In the provider's queue" : "Submitting"} · {ticking ? formatDuration((ticking - job.createdAt) / 1000) : "…"} elapsed
                      </p>
                    ))}
                  {job.error && (
                    <p role="alert" className="mt-2 flex items-start gap-1.5 text-[12px] text-rose-400">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                      <span>{job.error}</span>
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-1">
                    {job.status === "running" ? (
                      <Button size="sm" variant="ghost" icon={<Square className="size-3.5" />} onClick={() => void cancel(job.id)}>
                        Cancel
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" icon={<RefreshCw className="size-3.5" />} onClick={() => onRetry(job)} title={job.provider === "local" ? "Render again with the same settings" : "Run again with the same settings (billed again)"}>
                        {job.status === "done" ? "Again" : "Retry"}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => onReuse(job)}>
                      Reuse settings
                    </Button>
                    {job.assetId && <ClipDownload assetId={job.assetId} />}
                    {job.assetId && scenes.length > 0 && (
                      <Select
                        aria-label="Use for a scene"
                        className="h-8 w-auto text-[12.5px]"
                        value=""
                        onChange={(e) => {
                          if (e.target.value && job.assetId) onUseForScene(e.target.value, job.assetId);
                        }}
                      >
                        <option value="">Use for scene…</option>
                        {scenes.map((s) => (
                          <option key={s.id} value={s.id}>
                            {sceneLabel(s)}
                            {s.videoAssetId === job.assetId ? " ✓" : ""}
                          </option>
                        ))}
                      </Select>
                    )}
                    <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => setRemoving(job)} className="ml-auto">
                      Remove
                    </Button>
                  </div>
                </div>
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
        description={removing?.assetId ? "The clip is in the Asset Library. Keep it there, or delete it too (it is also removed from any scene using it)?" : "This entry has no clip."}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            {removing?.assetId && (
              <Button
                variant="danger"
                onClick={() => {
                  const j = removing;
                  setRemoving(null);
                  void remove(j.id, true).then(() => toast("Removed, and the clip deleted.", "success"));
                }}
              >
                Delete clip too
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
              {removing?.assetId ? "Keep clip" : "Remove"}
            </Button>
          </>
        }
      />
    </>
  );
}

function ClipDownload({ assetId }: { assetId: string }) {
  const asset = useAssets((s) => s.assets.find((a) => a.id === assetId));
  if (!asset) return null;
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={<Download className="size-3.5" />}
      onClick={() =>
        void assetRepo.getBlob(asset.id).then((blob) => {
          if (!blob) return toast("The file is missing from this browser's storage.", "error");
          downloadBlob(blob, `${safeFilename(asset.name)}.${blob.type === "video/webm" ? "webm" : "mp4"}`);
        })
      }
    >
      Download
    </Button>
  );
}
