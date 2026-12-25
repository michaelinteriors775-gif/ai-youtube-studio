"use client";

import { create } from "zustand";
import { assetRepo, imageJobRepo } from "@/lib/db";
import { newId } from "@/lib/format";
import { cancelImageJob, generateImages, ImageClientError, inputDataUrl, outputBlob, pollImages } from "@/lib/images/client";
import { imageModel, type GenerateResponse, type ImageAspect, type ImageProviderId, type ImageQuality } from "@/lib/images/protocol";
import { combinedAvoid, stylePreset, styledPrompt } from "@/lib/images/styles";
import type { ImageJob } from "@/lib/types";
import { useAssets } from "./assets";

export interface NewImageJob {
  projectId: string | null;
  sceneId: string | null;
  provider: ImageProviderId;
  model: string;
  prompt: string;
  style: string;
  negative: string;
  aspect: ImageAspect;
  count: number;
  seed: number | null;
  quality: ImageQuality | null;
  inputAssetIds: string[];
  strength: number | null;
}

interface ImageJobState {
  jobs: ImageJob[];
  loaded: boolean;
  error: string | null;
  load: () => Promise<void>;
  /** `onFinish` runs once when the job ends in this session (e.g. to put the image on a scene). */
  run: (params: NewImageJob, onFinish?: (job: ImageJob) => void) => Promise<ImageJob>;
  cancel: (id: string) => Promise<void>;
  remove: (id: string, deleteImages: boolean) => Promise<void>;
}

/** Live work, outside React and the database: abort controllers per job. */
const controllers = new Map<string, AbortController>();
const finishers = new Map<string, (job: ImageJob) => void>();
let resumed = false;

const POLL_DELAYS = [1500, 2000, 3000, 4000];
const POLL_LIMIT_MS = 10 * 60_000;
const CONCURRENCY = 2;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });

function assetName(prompt: string): string {
  const one = prompt.replace(/\s+/g, " ").trim();
  return one.length > 60 ? `${one.slice(0, 57)}…` : one || "Generated image";
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Image generation failed.");

export const useImageJobs = create<ImageJobState>((set, get) => {
  /** Applies a change in memory and persists it. */
  const patch = (id: string, fn: (j: ImageJob) => ImageJob) => {
    let next: ImageJob | null = null;
    set({
      jobs: get().jobs.map((j) => {
        if (j.id !== id) return j;
        next = { ...fn(j), updatedAt: Date.now() };
        return next;
      }),
    });
    if (next) void imageJobRepo.put(next).catch((e) => console.error("[images] could not save job", e));
  };

  const current = (id: string) => get().jobs.find((j) => j.id === id);

  /** Saves finished outputs to the Asset Library and records them on the job. */
  const saveOutputs = async (id: string, res: Extract<GenerateResponse, { status: "done" }>, signal: AbortSignal) => {
    const job = current(id);
    if (!job) return;
    const style = stylePreset(job.style);
    for (const out of res.images) {
      const blob = await outputBlob(job.provider, out, signal);
      const asset = await useAssets.getState().addGenerated(blob, {
        name: assetName(job.prompt),
        projectId: job.projectId,
        tags: ["ai-image", ...(style.id === "none" ? [] : [style.label.toLowerCase()])],
      });
      patch(id, (j) => ({ ...j, assetIds: [...j.assetIds, asset.id], seed: j.seed ?? res.seed }));
    }
  };

  /** Polls one provider job until it finishes, then saves its images. */
  const follow = async (id: string, remote: string, signal: AbortSignal) => {
    const job = current(id);
    if (!job) return;
    const started = Date.now();
    for (let i = 0; !signal.aborted; i++) {
      await sleep(POLL_DELAYS[Math.min(i, POLL_DELAYS.length - 1)], signal);
      if (signal.aborted) return;
      if (Date.now() - started > POLL_LIMIT_MS) {
        void cancelImageJob(job.provider, remote);
        throw new ImageClientError("unreachable", "The provider took more than 10 minutes, so the job was cancelled.");
      }
      let res: GenerateResponse;
      try {
        res = await pollImages(job.provider, remote, signal);
      } catch (e) {
        // A dropped connection while polling is not fatal: try again on the next tick.
        if (e instanceof ImageClientError && (e.code === "network" || e.code === "rate_limited")) continue;
        throw e;
      }
      if (res.status === "done") {
        await saveOutputs(id, res, signal);
        patch(id, (j) => ({ ...j, remote: j.remote.filter((r) => r !== remote) }));
        return;
      }
    }
  };

  const finish = (id: string, firstError: unknown, signal: AbortSignal) => {
    controllers.delete(id);
    patch(id, (j) => {
      const canceled = signal.aborted;
      const status = j.assetIds.length ? "done" : canceled ? "canceled" : "failed";
      // On a partial success the error stays as a warning ("2 of 4 made: …").
      const error = canceled ? null : firstError ? errorText(firstError) : status === "failed" ? "No image was returned." : null;
      return { ...j, status, remote: [], error };
    });
    const done = finishers.get(id);
    finishers.delete(id);
    const job = current(id);
    if (done && job) done(job);
  };

  const execute = async (id: string) => {
    const job = current(id)!;
    const model = imageModel(job.model);
    const ac = new AbortController();
    controllers.set(id, ac);
    let firstError: unknown = null;
    try {
      if (!model) throw new ImageClientError("bad_request", "This model is no longer available.");
      // Inputs are shrunk in the browser so requests stay small.
      const maxEdge = job.provider === "openai" ? 1024 : 768;
      const images: string[] = [];
      for (const assetId of job.inputAssetIds) {
        const blob = await assetRepo.getBlob(assetId);
        if (!blob) throw new ImageClientError("bad_request", "An input image was deleted from the library.");
        images.push(await inputDataUrl(blob, maxEdge, job.provider === "openai" ? 0.88 : 0.8));
      }
      const chunks: number[] = [];
      for (let left = job.count; left > 0; left -= model.maxPerRequest) chunks.push(Math.min(left, model.maxPerRequest));
      let next = 0;
      const worker = async () => {
        while (!ac.signal.aborted && next < chunks.length) {
          const index = next++;
          try {
            const res = await generateImages(
              {
                provider: job.provider,
                model: job.model,
                prompt: styledPrompt(job.prompt, job.style),
                negative: combinedAvoid(job.style, job.negative) || undefined,
                aspect: job.aspect,
                count: chunks[index],
                // A fixed seed still gives each request its own image.
                seed: model.seed && job.seed !== null ? job.seed + index : undefined,
                quality: job.quality ?? undefined,
                images: images.length ? images : undefined,
                strength: job.strength ?? undefined,
              },
              ac.signal,
            );
            if (res.status === "done") await saveOutputs(id, res, ac.signal);
            else {
              patch(id, (j) => ({ ...j, remote: [...j.remote, res.job] }));
              await follow(id, res.job, ac.signal);
            }
          } catch (e) {
            if (ac.signal.aborted) return;
            firstError ??= e;
            // Errors that will repeat for every request stop the whole job.
            if (e instanceof ImageClientError && ["auth", "credits", "not_configured", "forbidden", "content_policy", "bad_request", "network"].includes(e.code)) return;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, worker));
    } catch (e) {
      firstError ??= e;
    }
    finish(id, firstError, ac.signal);
  };

  /** After a reload: keep following provider jobs; requests cut off mid-flight can't be recovered. */
  const resume = () => {
    if (resumed) return;
    resumed = true;
    for (const job of get().jobs) {
      if (job.status !== "running" || controllers.has(job.id)) continue;
      if (!job.remote.length) {
        patch(job.id, (j) => ({ ...j, status: j.assetIds.length ? "done" : "failed", error: "Interrupted: the page was closed before this finished. The provider may still have charged for it." }));
        continue;
      }
      const ac = new AbortController();
      controllers.set(job.id, ac);
      void (async () => {
        let firstError: unknown = null;
        for (const remote of job.remote) {
          try {
            await follow(job.id, remote, ac.signal);
          } catch (e) {
            firstError ??= e;
          }
        }
        finish(job.id, firstError, ac.signal);
      })();
    }
  };

  return {
    jobs: [],
    loaded: false,
    error: null,

    load: async () => {
      if (get().loaded) return resume();
      try {
        const stored = await imageJobRepo.list();
        // Jobs started in this session before load finished stay first.
        const known = new Set(get().jobs.map((j) => j.id));
        set({ jobs: [...get().jobs, ...stored.filter((j) => !known.has(j.id))], loaded: true, error: null });
        resume();
      } catch (e) {
        set({ loaded: true, error: errorText(e) });
      }
    },

    run: async (params, onFinish) => {
      const now = Date.now();
      const job: ImageJob = {
        id: newId("img"),
        ...params,
        prompt: params.prompt.trim(),
        negative: params.negative.trim(),
        status: "running",
        remote: [],
        assetIds: [],
        error: null,
        createdAt: now,
        updatedAt: now,
      };
      set({ jobs: [job, ...get().jobs] });
      await imageJobRepo.put(job);
      if (onFinish) finishers.set(job.id, onFinish);
      void execute(job.id);
      return job;
    },

    cancel: async (id) => {
      const job = current(id);
      controllers.get(id)?.abort();
      if (job) for (const r of job.remote) void cancelImageJob(job.provider, r);
      if (job && !controllers.has(id) && job.status === "running") patch(id, (j) => ({ ...j, status: j.assetIds.length ? "done" : "canceled", remote: [] }));
    },

    remove: async (id, deleteImages) => {
      const job = current(id);
      if (!job) return;
      if (job.status === "running") await get().cancel(id);
      set({ jobs: get().jobs.filter((j) => j.id !== id) });
      await imageJobRepo.remove(id);
      if (deleteImages && job.assetIds.length) await useAssets.getState().remove(job.assetIds);
    },
  };
});
