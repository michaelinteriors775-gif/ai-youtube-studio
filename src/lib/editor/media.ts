"use client";

/**
 * Loads the media a timeline uses from this browser's storage: image bitmaps,
 * video blobs (and object URLs for the preview) and decoded audio. One cache
 * per open editor; `dispose()` frees it.
 */

import { assetRepo, takeRepo } from "@/lib/db";
import { MIX_RATE } from "./mix";

export class MediaCache {
  private images = new Map<string, Promise<ImageBitmap | null>>();
  private blobs = new Map<string, Promise<Blob | null>>();
  private urls = new Map<string, string>();
  private audio = new Map<string, Promise<AudioBuffer | null>>();
  /** Resolved values, for synchronous drawing. */
  readonly bitmaps = new Map<string, ImageBitmap | null>();
  readonly decoded = new Map<string, AudioBuffer | null>();
  /** Bumped by `dispose()`; loads that finish afterwards are dropped. */
  private gen = 0;

  blob(assetId: string): Promise<Blob | null> {
    let p = this.blobs.get(assetId);
    if (!p) {
      p = assetRepo.getBlob(assetId).then((b) => b ?? null, () => null);
      this.blobs.set(assetId, p);
    }
    return p;
  }

  image(assetId: string): Promise<ImageBitmap | null> {
    let p = this.images.get(assetId);
    if (!p) {
      const gen = this.gen;
      p = this.blob(assetId).then(async (b) => {
        const bmp = b ? await createImageBitmap(b).catch(() => null) : null;
        if (gen !== this.gen) {
          bmp?.close();
          return null;
        }
        this.bitmaps.set(assetId, bmp);
        return bmp;
      });
      this.images.set(assetId, p);
    }
    return p;
  }

  async videoUrl(assetId: string): Promise<string | null> {
    const have = this.urls.get(assetId);
    if (have) return have;
    const b = await this.blob(assetId);
    if (!b) return null;
    const url = this.urls.get(assetId) ?? URL.createObjectURL(b);
    this.urls.set(assetId, url);
    return url;
  }

  /** Decoded audio for "asset:<id>" or "take:<id>"; null when missing or silent. */
  audioBuffer(key: string): Promise<AudioBuffer | null> {
    let p = this.audio.get(key);
    if (!p) {
      const gen = this.gen;
      const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
      p = (kind === "take" ? takeRepo.getBlob(id).then((b) => b ?? null, () => null) : this.blob(id)).then(async (b) => {
        let buf: AudioBuffer | null = null;
        if (b) {
          try {
            buf = await new OfflineAudioContext(2, 1, MIX_RATE).decodeAudioData(await b.arrayBuffer());
          } catch {
            buf = null; // no audio track, or a format this browser can't decode
          }
        }
        if (gen !== this.gen) return null;
        this.decoded.set(key, buf);
        return buf;
      });
      this.audio.set(key, p);
    }
    return p;
  }

  /** Forget one asset (e.g. after it was deleted). */
  forget(assetId: string) {
    this.bitmaps.get(assetId)?.close();
    this.bitmaps.delete(assetId);
    this.images.delete(assetId);
    this.blobs.delete(assetId);
    const url = this.urls.get(assetId);
    if (url) URL.revokeObjectURL(url);
    this.urls.delete(assetId);
  }

  /** Frees everything. The cache can still be used afterwards (it reloads on demand). */
  dispose() {
    this.gen++;
    for (const b of this.bitmaps.values()) b?.close();
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.bitmaps.clear();
    this.urls.clear();
    this.images.clear();
    this.blobs.clear();
    this.audio.clear();
    this.decoded.clear();
  }
}
