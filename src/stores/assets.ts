"use client";

import { create } from "zustand";
import { assetRepo, requestPersistentStorage } from "@/lib/db";
import { newId } from "@/lib/format";
import { kindFromFile, probeFile } from "@/lib/media/probe";
import type { Asset } from "@/lib/types";
import { normalizeStoryboard } from "@/lib/docs";
import { toast } from "./toasts";
import { useProjects } from "./projects";

export type ImportStatus = "queued" | "analyzing" | "saving" | "done" | "error";

export interface ImportJob {
  id: string;
  name: string;
  size: number;
  status: ImportStatus;
  error?: string;
}

interface AssetState {
  assets: Asset[];
  loaded: boolean;
  error: string | null;
  imports: ImportJob[];
  load: () => Promise<void>;
  importFiles: (files: File[], projectId?: string | null) => Promise<Asset[]>;
  /** Saves audio or images the studio generated (e.g. narration) to the library. */
  addGenerated: (blob: Blob, meta: { name: string; projectId: string | null; tags?: string[]; waveform?: number[]; duration?: number; license?: Asset["license"] }) => Promise<Asset>;
  update: (id: string, patch: Partial<Pick<Asset, "name" | "tags" | "projectId" | "license">>) => Promise<void>;
  remove: (ids: string[]) => Promise<void>;
  clearFinishedImports: () => void;
}

const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB: practical IndexedDB limit per blob in most browsers

let persistRequested = false;

export const useAssets = create<AssetState>((set, get) => ({
  assets: [],
  loaded: false,
  error: null,
  imports: [],

  load: async () => {
    try {
      set({ assets: await assetRepo.list(), loaded: true, error: null });
    } catch (e) {
      set({ loaded: true, error: e instanceof Error ? e.message : "Could not open local database." });
    }
  },

  importFiles: async (files, projectId = null) => {
    if (!files.length) return [];
    if (!persistRequested) {
      persistRequested = true;
      // Ask the browser not to evict imported media under storage pressure.
      void requestPersistentStorage();
    }

    const jobs: ImportJob[] = files.map((f) => ({ id: newId("imp"), name: f.name, size: f.size, status: "queued" }));
    set({ imports: [...get().imports.filter((j) => j.status !== "done"), ...jobs] });
    const setJob = (id: string, patch: Partial<ImportJob>) =>
      set({ imports: get().imports.map((j) => (j.id === id ? { ...j, ...patch } : j)) });

    const created: Asset[] = [];
    // Sequential on purpose: decoding several large videos at once can exhaust memory.
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const job = jobs[i];
      try {
        if (!kindFromFile(file)) throw new Error("Unsupported file type");
        if (file.size > MAX_FILE_BYTES) throw new Error("File is larger than 2 GB");
        setJob(job.id, { status: "analyzing" });
        const probe = await probeFile(file);
        setJob(job.id, { status: "saving" });
        const now = Date.now();
        const asset: Asset = {
          id: newId("ast"),
          name: file.name.replace(/\.[^.]+$/, "") || file.name,
          kind: probe.kind,
          mime: file.type || "application/octet-stream",
          size: file.size,
          createdAt: now,
          updatedAt: now,
          source: "import",
          projectId,
          tags: [],
          duration: probe.duration,
          width: probe.width,
          height: probe.height,
          poster: probe.poster,
          waveform: probe.waveform,
        };
        await assetRepo.add(asset, file);
        created.push(asset);
        set({ assets: [asset, ...get().assets] });
        setJob(job.id, { status: "done" });
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Import failed";
        const quota = e instanceof DOMException && e.name === "QuotaExceededError";
        setJob(job.id, { status: "error", error: quota ? "Browser storage is full. Free space in Settings → Storage." : msg });
      }
    }

    const failed = jobs.length - created.length;
    if (created.length) {
      toast({ tone: "success", title: `Imported ${created.length} file${created.length > 1 ? "s" : ""}`, description: failed ? `${failed} failed — see the import panel.` : undefined });
    } else if (failed) {
      toast({ tone: "error", title: "Import failed", description: "See the import panel for details." });
    }
    return created;
  },

  addGenerated: async (blob, meta) => {
    if (!persistRequested) {
      persistRequested = true;
      void requestPersistentStorage();
    }
    const kind = blob.type.startsWith("image/") ? "image" : blob.type.startsWith("video/") ? "video" : "audio";
    let probe: Awaited<ReturnType<typeof probeFile>> | null = null;
    if (meta.duration === undefined) {
      try {
        probe = await probeFile(new File([blob], meta.name, { type: blob.type }));
      } catch {
        probe = null;
      }
    }
    const now = Date.now();
    const asset: Asset = {
      id: newId("ast"),
      name: meta.name,
      kind,
      mime: blob.type || "application/octet-stream",
      size: blob.size,
      createdAt: now,
      updatedAt: now,
      source: "generated",
      projectId: meta.projectId,
      tags: meta.tags ?? [],
      duration: meta.duration ?? probe?.duration,
      width: probe?.width,
      height: probe?.height,
      poster: probe?.poster,
      waveform: meta.waveform ?? probe?.waveform,
      ...(meta.license ? { license: meta.license } : {}),
    };
    try {
      await assetRepo.add(asset, blob);
    } catch (e) {
      if (e instanceof DOMException && e.name === "QuotaExceededError") throw new Error("Browser storage is full. Free space in Settings → Storage.");
      throw e;
    }
    set({ assets: [asset, ...get().assets] });
    return asset;
  },

  update: async (id, patch) => {
    const cur = get().assets.find((a) => a.id === id);
    if (!cur) return;
    const next = { ...cur, ...patch, updatedAt: Date.now() };
    await assetRepo.update(next);
    set({ assets: get().assets.map((a) => (a.id === id ? next : a)) });
  },

  remove: async (ids) => {
    await assetRepo.remove(ids);
    set({ assets: get().assets.filter((a) => !ids.includes(a.id)) });
    await forgetAssets(ids);
  },

  clearFinishedImports: () => set({ imports: get().imports.filter((j) => j.status !== "done" && j.status !== "error") }),
}));

/** Clears references to deleted assets: scene images and clips, character references and chosen thumbnails. */
async function forgetAssets(ids: string[]) {
  const gone = new Set(ids);
  const { projects, update } = useProjects.getState();
  for (const p of projects) {
    const board = p.storyboard ? normalizeStoryboard(p.storyboard) : null;
    const hits = board ? board.scenes.some((s) => (s.imageAssetId && gone.has(s.imageAssetId)) || (s.videoAssetId && gone.has(s.videoAssetId))) || board.characters.some((c) => c.referenceAssetId && gone.has(c.referenceAssetId)) : false;
    const thumb = !!p.thumbnailAssetId && gone.has(p.thumbnailAssetId);
    if (!hits && !thumb) continue;
    await update(p.id, {
      ...(thumb ? { thumbnailAssetId: null } : {}),
      ...(hits && board
        ? {
            storyboard: {
              ...board,
              scenes: board.scenes.map((s) => ({
                ...s,
                imageAssetId: s.imageAssetId && gone.has(s.imageAssetId) ? null : s.imageAssetId,
                videoAssetId: s.videoAssetId && gone.has(s.videoAssetId) ? null : s.videoAssetId,
              })),
              characters: board.characters.map((c) => (c.referenceAssetId && gone.has(c.referenceAssetId) ? { ...c, referenceAssetId: null } : c)),
            },
          }
        : {}),
    });
  }
}
