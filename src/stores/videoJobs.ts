"use client";

import { create } from "zustand";
import { assetRepo, videoJobRepo } from "@/lib/db";
import { newId } from "@/lib/format";
import { inputDataUrl } from "@/lib/images/client";
import { cancelVideoJob, downloadVideo, MediaClientError, pollVideo, submitVideo } from "@/lib/video/client";
import { MOTION_MOVES, MOTION_SIZES, renderMotion, type MotionMove } from "@/lib/video/motion";
import { estimateCost, videoModel, type VideoResponse } from "@/lib/video/protocol";
import type { VideoJob } from "@/lib/types";
import { useAssets } from "./assets";

export type NewVideoJob = Omit<VideoJob, "id" | "status" | "remote" | "assetId" | "error" | "createdAt" | "updatedAt" | "estimate">;

interface VideoJobState {
  jobs: VideoJob[];
  loaded: boolean;
  error: string | null;
  /** Render progress (0–1) of local clips running in this tab. */
  progress: Record<string, number>;
  load: () => Promise<void>;
  /** `onFinish` runs once when the job ends in this session (e.g. to put the clip on a scene). */
  run: (params: NewVideoJob, onFinish?: (job: VideoJob) => void) => Promise<VideoJob>;
  cancel: (id: string) => Promise<void>;
  remove: (id: string, deleteClip: boolean) => Promise<void>;
}

const controllers = new Map<string, AbortController>();
const finishers = new Map<string, (job: VideoJob) => void>();
let resumed = false;
/** Local renders use the CPU/GPU heavily, so they run one at a time. */
let localQueue: Promise<unknown> = Promise.resolve();

/** Video takes minutes: poll gently, and give up after 20 minutes. */
const POLL_DELAYS = [4000, 5000, 7000, 10_000];
const POLL_LIMIT_MS = 20 * 60_000;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });

function clipName(job: VideoJob): string {
  if (job.provider === "local") {
    const move = MOTION_MOVES.find((m) => m.id === job.model)?.label ?? "Pan & zoom";
    return `${move} · ${job.duration}s`;
  }
  const one = job.prompt.replace(/\s+/g, " ").trim();
  return one.length > 60 ? `${one.slice(0, 57)}…` : one || "Generated clip";
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Video generation failed.");

export const useVideoJobs = create<VideoJobState>((set, get) => {
  const patch = (id: string, fn: (j: VideoJob) => VideoJob) => {
    let next: VideoJob | null = null;
    set({
      jobs: get().jobs.map((j) => {
        if (j.id !== id) return j;
        next = { ...fn(j), updatedAt: Date.now() };
        return next;
      }),
    });
    if (next) void videoJobRepo.put(next).catch((e) => console.error("[video] could not save job", e));
  };
  const current = (id: string) => get().jobs.find((j) => j.id === id);
  const setProgress = (id: string, value: number | null) => {
    const progress = { ...get().progress };
    if (value === null) delete progress[id];
    else progress[id] = value;
    set({ progress });
  };

  const save = async (id: string, blob: Blob, tags: string[]) => {
    const job = current(id);
    if (!job) return;
    const asset = await useAssets.getState().addGenerated(blob, { name: clipName(job), projectId: job.projectId, tags });
    patch(id, (j) => ({ ...j, assetId: asset.id, remote: null }));
  };

  const follow = async (id: string, remote: string, signal: AbortSignal) => {
    const job = current(id);
    if (!job || job.provider === "local") return;
    const provider = job.provider;
    const started = job.createdAt;
    for (let i = 0; !signal.aborted; i++) {
      await sleep(POLL_DELAYS[Math.min(i, POLL_DELAYS.length - 1)], signal);
      if (signal.aborted) return;
      if (Date.now() - started > POLL_LIMIT_MS) {
        void cancelVideoJob(provider, remote);
        throw new MediaClientError("unreachable", "The provider took more than 20 minutes, so the job was cancelled.");
      }
      let res: VideoResponse;
      try {
        res = await pollVideo(provider, remote, signal);
      } catch (e) {
        if (e instanceof MediaClientError && (e.code === "network" || e.code === "rate_limited")) continue;
        throw e;
      }
      if (res.status === "done") {
        if (res.seed !== null) patch(id, (j) => ({ ...j, seed: j.seed ?? res.seed }));
        await save(id, await downloadVideo(provider, res.url, signal), ["ai-video", videoModel(job.model)?.label.toLowerCase() ?? provider]);
        return;
      }
    }
  };

  const finish = (id: string, error: unknown, signal: AbortSignal) => {
    controllers.delete(id);
    setProgress(id, null);
    patch(id, (j) => {
      const status = j.assetId ? "done" : signal.aborted ? "canceled" : "failed";
      return { ...j, status, remote: status === "done" ? null : j.remote, error: status === "failed" ? errorText(error) : null };
    });
    const job = current(id);
    const cb = finishers.get(id);
    finishers.delete(id);
    if (job && cb) cb(job);
  };

  const loadStart = async (assetId: string | null): Promise<Blob | null> => {
    if (!assetId) return null;
    const blob = await assetRepo.getBlob(assetId);
    if (!blob) throw new MediaClientError("bad_request", "The start image is missing from the library.");
    return blob;
  };

  const execute = async (id: string, signal: AbortSignal) => {
    const job = current(id)!;
    let error: unknown = null;
    try {
      const image = await loadStart(job.imageAssetId);
      if (job.provider === "local") {
        if (!image) throw new MediaClientError("bad_request", "Pan & zoom needs a start image.");
        const [width, height] = MOTION_SIZES[job.resolution]?.[job.aspect ?? "16:9"] ?? [1280, 720];
        const turn = localQueue.then(() =>
          signal.aborted ? null : renderMotion({ image, move: job.model as MotionMove, duration: job.duration, width, height, intensity: job.intensity ?? 0.15, signal, onProgress: (f) => setProgress(id, f) }),
        );
        localQueue = turn.catch(() => undefined);
        const blob = await turn;
        if (!blob) return;
        if (signal.aborted) return;
        await save(id, blob, ["pan-zoom"]);
        return;
      }
      // Start images are sent as JPEG data URLs, at most 1280 px on the long edge (720p input).
      const dataUrl = image ? await inputDataUrl(image, 1280, 0.9) : undefined;
      const res = await submitVideo(
        { provider: job.provider, model: job.model, prompt: job.prompt, negative: job.negative, duration: job.duration, resolution: job.resolution, aspect: job.aspect ?? undefined, audio: job.audio, seed: job.seed, image: dataUrl },
        signal,
      );
      if (res.status === "done") {
        await save(id, await downloadVideo(job.provider, res.url, signal), ["ai-video"]);
        return;
      }
      patch(id, (j) => ({ ...j, remote: res.job }));
      await follow(id, res.job, signal);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError") && !(e instanceof MediaClientError && e.code === "aborted")) error = e;
    } finally {
      finish(id, error, signal);
    }
  };

  /** After a reload: AI jobs with a provider id are followed again; local renders can't resume. */
  const resume = () => {
    if (resumed) return;
    resumed = true;
    for (const job of get().jobs) {
      if (job.status !== "running") continue;
      if (job.provider !== "local" && job.remote) {
        const controller = new AbortController();
        controllers.set(job.id, controller);
        const remote = job.remote;
        void (async () => {
          let error: unknown = null;
          try {
            await follow(job.id, remote, controller.signal);
          } catch (e) {
            error = e;
          } finally {
            finish(job.id, error, controller.signal);
          }
        })();
      } else {
        patch(job.id, (j) => ({ ...j, status: "failed", error: j.provider === "local" ? "Interrupted: the page closed while rendering. Render it again." : "Interrupted before the provider accepted the job. Nothing was charged for it." }));
      }
    }
  };

  return {
    jobs: [],
    loaded: false,
    error: null,
    progress: {},

    load: async () => {
      if (get().loaded) return;
      try {
        set({ jobs: await videoJobRepo.list(), loaded: true, error: null });
        resume();
      } catch (e) {
        set({ loaded: true, error: e instanceof Error ? e.message : "Could not open the local database." });
      }
    },

    run: async (params, onFinish) => {
      const now = Date.now();
      const model = params.provider === "local" ? null : videoModel(params.model);
      const job: VideoJob = {
        ...params,
        id: newId("vid"),
        estimate: model ? estimateCost(model, params.duration, params.resolution, params.audio) : null,
        status: "running",
        remote: null,
        assetId: null,
        error: null,
        createdAt: now,
        updatedAt: now,
      };
      set({ jobs: [job, ...get().jobs] });
      await videoJobRepo.put(job);
      if (onFinish) finishers.set(job.id, onFinish);
      const controller = new AbortController();
      controllers.set(job.id, controller);
      void execute(job.id, controller.signal);
      return job;
    },

    cancel: async (id) => {
      const job = current(id);
      controllers.get(id)?.abort();
      if (job && job.provider !== "local" && job.remote) await cancelVideoJob(job.provider, job.remote);
      if (job && !controllers.has(id) && job.status === "running") patch(id, (j) => ({ ...j, status: "canceled", remote: null }));
    },

    remove: async (id, deleteClip) => {
      const job = current(id);
      if (!job) return;
      if (job.status === "running") await get().cancel(id);
      set({ jobs: get().jobs.filter((j) => j.id !== id) });
      await videoJobRepo.remove(id);
      if (deleteClip && job.assetId) await useAssets.getState().remove([job.assetId]);
    },
  };
});
