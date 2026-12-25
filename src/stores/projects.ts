"use client";

import { create } from "zustand";
import { projectRepo, revisionRepo, takeRepo } from "@/lib/db";
import { newId } from "@/lib/format";
import { remapTakes } from "@/lib/editor/model";
import { normalizeProject } from "@/lib/projectModel";
import { forkYouTube } from "@/lib/youtube/project";
import { VIDEO_FORMATS, type Project, type Revision, type VideoFormat } from "@/lib/types";

export interface NewProjectInput {
  name: string;
  description?: string;
  niche?: string;
  format: VideoFormat;
  targetDate?: string | null;
}

interface ProjectState {
  projects: Project[];
  loaded: boolean;
  error: string | null;
  load: () => Promise<void>;
  create: (input: NewProjectInput) => Promise<Project>;
  update: (id: string, patch: Partial<Omit<Project, "id" | "createdAt" | "schemaVersion">>) => Promise<void>;
  duplicate: (id: string) => Promise<Project>;
  remove: (id: string, deleteAssets: boolean) => Promise<void>;
  snapshot: (id: string, label: string) => Promise<void>;
  restore: (rev: Revision) => Promise<void>;
  importProject: (data: unknown) => Promise<Project>;
}

function blankProject(input: NewProjectInput): Project {
  const now = Date.now();
  const aspect = VIDEO_FORMATS.find((f) => f.id === input.format)?.aspect ?? "16:9";
  return {
    id: newId("prj"),
    schemaVersion: 1,
    name: input.name.trim() || "Untitled project",
    description: input.description?.trim() ?? "",
    niche: input.niche?.trim() ?? "",
    format: input.format,
    status: "idea",
    targetDate: input.targetDate || null,
    notes: "",
    createdAt: now,
    updatedAt: now,
    exportSettings: { resolution: "1080p", fps: 30, aspect },
    script: null,
    storyboard: null,
    narration: null,
    timeline: null,
    thumbnail: null,
    thumbnailAssetId: null,
    seo: null,
    youtube: null,
  };
}

export const useProjects = create<ProjectState>((set, get) => ({
  projects: [],
  loaded: false,
  error: null,

  load: async () => {
    try {
      // Repaired on the way in, so an old or damaged record can't break the pages that show it.
      const projects = (await projectRepo.list()).map((p) => normalizeProject(p, { mode: "stored" })).filter((p): p is Project => p !== null);
      set({ projects, loaded: true, error: null });
    } catch (e) {
      set({ loaded: true, error: e instanceof Error ? e.message : "Could not open local database." });
    }
  },

  create: async (input) => {
    const p = blankProject(input);
    await projectRepo.put(p);
    set({ projects: [p, ...get().projects] });
    return p;
  },

  update: async (id, patch) => {
    const current = get().projects.find((p) => p.id === id) ?? normalizeProject(await projectRepo.get(id), { mode: "stored" });
    if (!current) throw new Error("Project not found");
    const next: Project = { ...current, ...patch, updatedAt: Date.now() };
    await projectRepo.put(next);
    set({ projects: [next, ...get().projects.filter((p) => p.id !== id)] });
  },

  duplicate: async (id) => {
    const src = get().projects.find((p) => p.id === id);
    if (!src) throw new Error("Project not found");
    const now = Date.now();
    const copy: Project = structuredClone({ ...src, id: newId("prj"), name: `${src.name} (copy)`, createdAt: now, updatedAt: now, status: src.status === "published" ? "ready" : src.status });
    copy.youtube = forkYouTube(src.youtube);
    // Narration audio is copied so each project owns its takes (deleting one project keeps the other's audio).
    if (copy.narration) {
      const ids = copy.narration.segments.flatMap((s) => (s.take ? [s.take.id] : []));
      const map = await takeRepo.copy(ids, copy.id, () => newId("tk"));
      copy.narration = { ...copy.narration, segments: copy.narration.segments.map((s) => (s.take ? { ...s, take: map.has(s.take.id) ? { ...s.take, id: map.get(s.take.id)! } : null } : s)) };
      if (copy.timeline) copy.timeline = remapTakes(copy.timeline, map);
    }
    await projectRepo.put(copy);
    set({ projects: [copy, ...get().projects] });
    return copy;
  },

  remove: async (id, deleteAssets) => {
    await projectRepo.remove(id, { deleteAssets });
    set({ projects: get().projects.filter((p) => p.id !== id) });
  },

  snapshot: async (id, label) => {
    const p = get().projects.find((x) => x.id === id);
    if (!p) return;
    await revisionRepo.add({ id: newId("rev"), projectId: id, createdAt: Date.now(), label, snapshot: structuredClone(p) });
  },

  restore: async (rev) => {
    // Keep a safety snapshot of the state we are about to overwrite.
    await get().snapshot(rev.projectId, "Before restore");
    const snap = normalizeProject({ ...structuredClone(rev.snapshot), id: rev.projectId }, { mode: "stored" });
    if (!snap) throw new Error("This version can't be restored.");
    const restored: Project = { ...snap, updatedAt: Date.now() };
    await projectRepo.put(restored);
    set({ projects: [restored, ...get().projects.filter((p) => p.id !== rev.projectId)] });
  },

  importProject: async (data) => {
    const raw = (data as { project?: unknown })?.project ?? data;
    const p = raw && typeof raw === "object" && (raw as { schemaVersion?: unknown }).schemaVersion === 1 ? normalizeProject(raw, { mode: "import" }) : null;
    if (!p) throw new Error("This file is not a Kiln Studio project export.");
    await projectRepo.put(p);
    set({ projects: [p, ...get().projects] });
    return p;
  },
}));
