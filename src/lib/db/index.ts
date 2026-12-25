"use client";

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Asset, AssistantThread, ImageJob, Project, Revision, VideoJob, VoiceProfile } from "@/lib/types";

/** Audio of one narration take. Kept out of the project document so projects stay small. */
export interface TakeRecord {
  id: string;
  projectId: string;
  blob: Blob;
  createdAt: number;
}

/**
 * Local persistence. Everything a user creates in Phase 1 lives in IndexedDB
 * in their own browser: no account, no upload, no server cost.
 * Repositories below are the only code that talks to the database.
 */
interface KilnDB extends DBSchema {
  projects: { key: string; value: Project; indexes: { updatedAt: number } };
  assets: { key: string; value: Asset; indexes: { projectId: string; createdAt: number } };
  blobs: { key: string; value: Blob };
  revisions: { key: string; value: Revision; indexes: { projectId: string } };
  threads: { key: string; value: AssistantThread };
  voiceProfiles: { key: string; value: VoiceProfile };
  takes: { key: string; value: TakeRecord; indexes: { projectId: string } };
  imageJobs: { key: string; value: ImageJob; indexes: { projectId: string } };
  videoJobs: { key: string; value: VideoJob; indexes: { projectId: string } };
}

const DB_NAME = "kiln-studio";
const DB_VERSION = 5;

let dbPromise: Promise<IDBPDatabase<KilnDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<KilnDB>> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available in this browser."));
  }
  dbPromise ??= openDB<KilnDB>(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const projects = db.createObjectStore("projects", { keyPath: "id" });
        projects.createIndex("updatedAt", "updatedAt");
        const assets = db.createObjectStore("assets", { keyPath: "id" });
        assets.createIndex("projectId", "projectId");
        assets.createIndex("createdAt", "createdAt");
        db.createObjectStore("blobs");
        const revisions = db.createObjectStore("revisions", { keyPath: "id" });
        revisions.createIndex("projectId", "projectId");
      }
      // v2 (phase 2): AI Assistant conversations.
      if (oldVersion < 2) db.createObjectStore("threads", { keyPath: "id" });
      // v3 (phase 3): voice profiles and narration audio.
      if (oldVersion < 3) {
        db.createObjectStore("voiceProfiles", { keyPath: "id" });
        db.createObjectStore("takes", { keyPath: "id" }).createIndex("projectId", "projectId");
      }
      // v4 (phase 4): image generation history (the images themselves are assets).
      if (oldVersion < 4) db.createObjectStore("imageJobs", { keyPath: "id" }).createIndex("projectId", "projectId");
      if (oldVersion < 5) db.createObjectStore("videoJobs", { keyPath: "id" }).createIndex("projectId", "projectId");
    },
    blocking() {
      // Another tab wants a newer schema: close so it can upgrade.
      dbPromise?.then((db) => db.close());
      dbPromise = null;
    },
  });
  return dbPromise;
}

/* ---------------------------------- Projects --------------------------------- */

export const projectRepo = {
  async list(): Promise<Project[]> {
    const db = await getDB();
    const all = await db.getAll("projects");
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async get(id: string): Promise<Project | undefined> {
    return (await getDB()).get("projects", id);
  },
  async put(project: Project): Promise<void> {
    await (await getDB()).put("projects", project);
  },
  /** Deletes the project and its revisions. Assets are either deleted or unlinked. */
  async remove(id: string, opts: { deleteAssets: boolean }): Promise<void> {
    const db = await getDB();
    const tx = db.transaction(["projects", "assets", "blobs", "revisions", "threads", "takes", "imageJobs", "videoJobs"], "readwrite");
    await tx.objectStore("projects").delete(id);
    const videoKeys = await tx.objectStore("videoJobs").index("projectId").getAllKeys(id);
    await Promise.all(videoKeys.map((k) => tx.objectStore("videoJobs").delete(k)));
    const jobKeys = await tx.objectStore("imageJobs").index("projectId").getAllKeys(id);
    await Promise.all(jobKeys.map((k) => tx.objectStore("imageJobs").delete(k)));
    await tx.objectStore("threads").delete(id);
    const takeKeys = await tx.objectStore("takes").index("projectId").getAllKeys(id);
    await Promise.all(takeKeys.map((k) => tx.objectStore("takes").delete(k)));
    const revKeys = await tx.objectStore("revisions").index("projectId").getAllKeys(id);
    await Promise.all(revKeys.map((k) => tx.objectStore("revisions").delete(k)));
    const assets = await tx.objectStore("assets").index("projectId").getAll(id);
    for (const a of assets) {
      if (opts.deleteAssets) {
        await tx.objectStore("assets").delete(a.id);
        await tx.objectStore("blobs").delete(a.id);
      } else {
        await tx.objectStore("assets").put({ ...a, projectId: null, updatedAt: Date.now() });
      }
    }
    await tx.done;
  },
};

/* ---------------------------------- Revisions -------------------------------- */

const MAX_REVISIONS_PER_PROJECT = 30;

export const revisionRepo = {
  async list(projectId: string): Promise<Revision[]> {
    const db = await getDB();
    const all = await db.getAllFromIndex("revisions", "projectId", projectId);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  async add(rev: Revision): Promise<void> {
    const db = await getDB();
    await db.put("revisions", rev);
    const all = await this.list(rev.projectId);
    const excess = all.slice(MAX_REVISIONS_PER_PROJECT);
    await Promise.all(excess.map((r) => db.delete("revisions", r.id)));
  },
  async remove(id: string): Promise<void> {
    await (await getDB()).delete("revisions", id);
  },
};

/* ---------------------------------- Threads ---------------------------------- */

export const threadRepo = {
  async get(id: string): Promise<AssistantThread | undefined> {
    return (await getDB()).get("threads", id);
  },
  async put(thread: AssistantThread): Promise<void> {
    await (await getDB()).put("threads", thread);
  },
  async remove(id: string): Promise<void> {
    await (await getDB()).delete("threads", id);
  },
};

/* --------------------------------- Voice ------------------------------------ */

export const voiceProfileRepo = {
  async list(): Promise<VoiceProfile[]> {
    const all = await (await getDB()).getAll("voiceProfiles");
    return all.sort((a, b) => a.name.localeCompare(b.name));
  },
  async put(profile: VoiceProfile): Promise<void> {
    await (await getDB()).put("voiceProfiles", profile);
  },
  async remove(id: string): Promise<void> {
    await (await getDB()).delete("voiceProfiles", id);
  },
};

export const takeRepo = {
  async put(record: TakeRecord): Promise<void> {
    await (await getDB()).put("takes", record);
  },
  async getBlob(id: string): Promise<Blob | undefined> {
    return (await (await getDB()).get("takes", id))?.blob;
  },
  async remove(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const tx = (await getDB()).transaction("takes", "readwrite");
    await Promise.all(ids.map((id) => tx.store.delete(id)));
    await tx.done;
  },
  /** Copies takes to another project under new ids. Returns old id → new id. */
  async copy(ids: string[], projectId: string, makeId: () => string): Promise<Map<string, string>> {
    const db = await getDB();
    const map = new Map<string, string>();
    for (const id of ids) {
      const rec = await db.get("takes", id);
      if (!rec) continue;
      const nid = makeId();
      await db.put("takes", { ...rec, id: nid, projectId, createdAt: Date.now() });
      map.set(id, nid);
    }
    return map;
  },
};

/* --------------------------------- Images ------------------------------------ */

export const imageJobRepo = {
  async list(): Promise<ImageJob[]> {
    const all = await (await getDB()).getAll("imageJobs");
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  async put(job: ImageJob): Promise<void> {
    await (await getDB()).put("imageJobs", job);
  },
  async remove(id: string): Promise<void> {
    await (await getDB()).delete("imageJobs", id);
  },
};

/* --------------------------------- Video ------------------------------------- */

export const videoJobRepo = {
  async list(): Promise<VideoJob[]> {
    const all = await (await getDB()).getAll("videoJobs");
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  async put(job: VideoJob): Promise<void> {
    await (await getDB()).put("videoJobs", job);
  },
  async remove(id: string): Promise<void> {
    await (await getDB()).delete("videoJobs", id);
  },
};

/* ----------------------------------- Assets ---------------------------------- */

export const assetRepo = {
  async list(): Promise<Asset[]> {
    const db = await getDB();
    const all = await db.getAll("assets");
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  async add(asset: Asset, blob: Blob): Promise<void> {
    const db = await getDB();
    const tx = db.transaction(["assets", "blobs"], "readwrite");
    await tx.objectStore("blobs").put(blob, asset.id);
    await tx.objectStore("assets").put(asset);
    await tx.done;
  },
  async update(asset: Asset): Promise<void> {
    await (await getDB()).put("assets", asset);
  },
  async getBlob(id: string): Promise<Blob | undefined> {
    return (await getDB()).get("blobs", id);
  },
  async remove(ids: string[]): Promise<void> {
    const db = await getDB();
    const tx = db.transaction(["assets", "blobs"], "readwrite");
    for (const id of ids) {
      await tx.objectStore("assets").delete(id);
      await tx.objectStore("blobs").delete(id);
    }
    await tx.done;
  },
};

/* ----------------------------------- Storage --------------------------------- */

export async function storageEstimate(): Promise<{ usage: number; quota: number; persisted: boolean } | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
  const [{ usage = 0, quota = 0 }, persisted] = await Promise.all([
    navigator.storage.estimate(),
    navigator.storage.persisted?.() ?? Promise.resolve(false),
  ]);
  return { usage, quota, persisted };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
  return navigator.storage.persist();
}

export async function clearAllData(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(["projects", "assets", "blobs", "revisions", "threads", "voiceProfiles", "takes", "imageJobs", "videoJobs"], "readwrite");
  await Promise.all([
    tx.objectStore("videoJobs").clear(),
    tx.objectStore("imageJobs").clear(),
    tx.objectStore("voiceProfiles").clear(),
    tx.objectStore("takes").clear(),
    tx.objectStore("threads").clear(),
    tx.objectStore("projects").clear(),
    tx.objectStore("assets").clear(),
    tx.objectStore("blobs").clear(),
    tx.objectStore("revisions").clear(),
  ]);
  await tx.done;
}
