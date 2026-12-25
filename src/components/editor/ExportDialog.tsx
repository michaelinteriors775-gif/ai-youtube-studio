"use client";

import { AlertTriangle, CheckCircle2, Download } from "lucide-react";
import { useRef, useState } from "react";
import { AssetVideo } from "@/components/animation/shared";
import { Button, Dialog, Field, Meter, Select } from "@/components/ui";
import { assetRepo } from "@/lib/db";
import { downloadBlob, safeFilename } from "@/lib/download";
import { canExport, ExportError, exportTimeline, type ExportProgress, type ExportSettings } from "@/lib/editor/export";
import type { MediaCache } from "@/lib/editor/media";
import { hasSound } from "@/lib/editor/mix";
import { timelineDuration } from "@/lib/editor/model";
import { SIZES } from "@/lib/editor/render";
import { formatBytes, formatDuration } from "@/lib/format";
import type { Asset, Project } from "@/lib/types";
import { useSecondTicker } from "@/lib/useSecondTicker";
import { useLeaveWarning } from "@/lib/useLeaveWarning";
import { useAssets } from "@/stores/assets";
import { useEditor } from "@/stores/editor";
import { useProjects } from "@/stores/projects";
import { fontFamilyOf, isMissing, usePlayer, type MediaInfo } from "./shared";

type Phase = { kind: "settings" } | { kind: "running"; progress: ExportProgress; startedAt: number } | { kind: "done"; asset: Asset; warnings: string[]; seconds: number } | { kind: "error"; message: string };

export function ExportDialog({ open, onClose, project, cache, info }: { open: boolean; onClose: () => void; project: Project; cache: MediaCache; info: MediaInfo }) {
  const doc = useEditor((s) => s.doc);
  const { player, setPlaying } = usePlayer();
  const [settings, setSettings] = useState<ExportSettings>(project.exportSettings);
  const [phase, setPhase] = useState<Phase>({ kind: "settings" });
  useLeaveWarning(phase.kind === "running");
  const abort = useRef<AbortController | null>(null);
  const now = useSecondTicker(phase.kind === "running");

  if (!doc) return null;
  const duration = timelineDuration(doc);
  const missing = doc.clips.filter((c) => isMissing(c, info)).length;
  const supported = typeof window !== "undefined" && canExport();
  const [W, H] = SIZES[settings.resolution][settings.aspect];

  const close = () => {
    if (phase.kind === "running") {
      abort.current?.abort();
      return;
    }
    setPhase({ kind: "settings" });
    onClose();
  };

  const start = async () => {
    player?.pause();
    setPlaying(false);
    await useEditor.getState().flush();
    void useProjects.getState().update(project.id, { exportSettings: settings });
    const ac = new AbortController();
    abort.current = ac;
    const startedAt = Date.now();
    setPhase({ kind: "running", progress: { frame: 0, frames: 1, stage: "preparing" }, startedAt });
    try {
      const result = await exportTimeline({ doc, settings, cache, fontFamily: fontFamilyOf(), signal: ac.signal, onProgress: (progress) => setPhase({ kind: "running", progress, startedAt }) });
      const ext = result.mime === "video/mp4" ? "mp4" : "webm";
      const res = settings.resolution === "2160p" ? "4K" : settings.resolution;
      const asset = await useAssets.getState().addGenerated(result.blob, { name: `${project.name} — ${res} ${settings.fps}fps.${ext}`, projectId: project.id, tags: ["export"] });
      await result.release();
      setPhase({ kind: "done", asset, warnings: result.warnings, seconds: (Date.now() - startedAt) / 1000 });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") setPhase({ kind: "settings" });
      else setPhase({ kind: "error", message: e instanceof ExportError || e instanceof Error ? e.message : "Export failed." });
    } finally {
      abort.current = null;
    }
  };

  const download = async (asset: Asset) => {
    const blob = await assetRepo.getBlob(asset.id);
    if (blob) downloadBlob(blob, `${safeFilename(project.name)}-${settings.resolution}.${asset.mime === "video/webm" ? "webm" : "mp4"}`);
  };

  const running = phase.kind === "running" ? phase : null;
  const frac = running ? running.progress.frame / Math.max(1, running.progress.frames) : 0;
  const elapsed = running && now ? (now - running.startedAt) / 1000 : 0;
  const remaining = running && frac > 0.03 && elapsed > 3 ? (elapsed / frac) * (1 - frac) : null;

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Export video"
      description="Renders the timeline into a video file on this device. Free; nothing is uploaded."
      footer={
        phase.kind === "running" ? (
          <Button variant="ghost" onClick={() => abort.current?.abort()}>
            Cancel export
          </Button>
        ) : phase.kind === "done" ? (
          <>
            <Button variant="ghost" onClick={close}>
              Close
            </Button>
            <Button variant="primary" icon={<Download className="size-4" />} onClick={() => void download(phase.asset)}>
              Download
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!supported || duration <= 0} onClick={() => void start()}>
              {phase.kind === "error" ? "Try again" : "Export"}
            </Button>
          </>
        )
      }
    >
      {(phase.kind === "settings" || phase.kind === "error") && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Resolution" htmlFor="ex-res">
              <Select id="ex-res" value={settings.resolution} onChange={(e) => setSettings({ ...settings, resolution: e.target.value as ExportSettings["resolution"] })}>
                <option value="720p">720p</option>
                <option value="1080p">1080p</option>
                <option value="2160p">4K (2160p)</option>
              </Select>
            </Field>
            <Field label="Frame rate" htmlFor="ex-fps">
              <Select id="ex-fps" value={settings.fps} onChange={(e) => setSettings({ ...settings, fps: Number(e.target.value) as ExportSettings["fps"] })}>
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </Select>
            </Field>
            <Field label="Shape" htmlFor="ex-aspect">
              <Select id="ex-aspect" value={settings.aspect} onChange={(e) => setSettings({ ...settings, aspect: e.target.value as ExportSettings["aspect"] })}>
                <option value="16:9">16:9 (YouTube)</option>
                <option value="9:16">9:16 (Shorts)</option>
                <option value="1:1">1:1 (square)</option>
              </Select>
            </Field>
          </div>
          <p className="text-[12.5px] text-ink-300">
            {formatDuration(duration)} at {W}×{H}, {Math.ceil(duration * settings.fps).toLocaleString()} frames, {hasSound(doc) ? "with sound" : "no sound on the timeline"}. MP4 (H.264) where the browser supports it, otherwise WebM. Saved to the Asset Library, ready to download.
          </p>
          {settings.resolution === "2160p" && <p className="text-[12px] text-ink-400">4K takes several times longer than 1080p and needs a browser and graphics hardware that can encode it; if not, the export stops with a message.</p>}
          {missing > 0 && (
            <p className="flex gap-1.5 text-[12px] text-amber-400">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              {missing} clip{missing === 1 ? " uses" : "s use"} media that is no longer in this browser; {missing === 1 ? "it is" : "they are"} left out.
            </p>
          )}
          {!supported && <p className="text-[12px] text-rose-400">This browser can&apos;t encode video. Use a current Chrome, Edge or Safari.</p>}
          {phase.kind === "error" && (
            <p role="alert" className="flex gap-1.5 text-[12.5px] text-rose-400">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              {phase.message}
            </p>
          )}
          <p className="text-[11.5px] text-ink-500">Keep this tab open while it renders; rendering pauses if the tab is in the background on some devices.</p>
        </div>
      )}

      {running && (
        <div className="space-y-2" aria-live="polite">
          <Meter value={frac} label="Export progress" />
          <p className="text-[12.5px] text-ink-300">
            {running.progress.stage === "preparing" ? "Loading media…" : running.progress.stage === "finishing" ? "Finishing the file…" : `Frame ${running.progress.frame.toLocaleString()} of ${running.progress.frames.toLocaleString()} · ${Math.round(frac * 100)}%`}
          </p>
          <p className="text-[12px] text-ink-500">
            {formatDuration(elapsed)} elapsed{remaining !== null ? ` · about ${formatDuration(remaining)} left at the current speed` : ""}
          </p>
        </div>
      )}

      {phase.kind === "done" && (
        <div className="space-y-3">
          <AssetVideo assetId={phase.asset.id} label="Exported video" className="aspect-video w-full rounded-lg" controls />
          <p className="flex items-center gap-1.5 text-[12.5px] text-sage-400">
            <CheckCircle2 className="size-4" /> Rendered in {formatDuration(phase.seconds)} · {formatBytes(phase.asset.size)} · saved to the Asset Library as “{phase.asset.name}”.
          </p>
          {phase.warnings.map((w) => (
            <p key={w} className="flex gap-1.5 text-[12px] text-amber-400">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              {w}
            </p>
          ))}
        </div>
      )}
    </Dialog>
  );
}
