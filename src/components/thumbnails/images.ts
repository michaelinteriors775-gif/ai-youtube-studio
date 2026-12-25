"use client";

import { useEffect, useState } from "react";
import { assetRepo } from "@/lib/db";
import type { ImageSource } from "@/lib/thumbnail/render";
import type { Asset } from "@/lib/types";

// Asset files never change after they are saved, so decoded images are kept
// for the session and shared between the editor, previews and export.
const cache = new Map<string, Promise<ImageSource | "missing">>();

export function loadThumbImage(id: string): Promise<ImageSource | "missing"> {
  let p = cache.get(id);
  if (!p) {
    p = (async () => {
      const blob = await assetRepo.getBlob(id).catch(() => undefined);
      if (!blob) return "missing" as const;
      try {
        const bmp = await createImageBitmap(blob);
        return { source: bmp, width: bmp.width, height: bmp.height };
      } catch {
        return "missing" as const;
      }
    })();
    cache.set(id, p);
    // Don't cache a miss: the asset may be added later (e.g. a cut-out still saving).
    void p.then((r) => {
      if (r === "missing") cache.delete(id);
    });
  }
  return p;
}

/** Loads the given image assets; ids not in the library resolve to "missing". */
export function useThumbImages(ids: string[], assets: Asset[], assetsLoaded: boolean): Map<string, ImageSource | "missing"> {
  const [map, setMap] = useState<Map<string, ImageSource | "missing">>(() => new Map());
  const key = ids.join(",");
  useEffect(() => {
    let alive = true;
    const known = new Set(assets.map((a) => a.id));
    void Promise.all(
      key
        .split(",")
        .filter(Boolean)
        .map(async (id) => [id, assetsLoaded && !known.has(id) ? ("missing" as const) : await loadThumbImage(id)] as const),
    ).then((entries) => {
      if (alive) setMap(new Map(entries));
    });
    return () => {
      alive = false;
    };
  }, [key, assets, assetsLoaded]);
  return map;
}
