"use client";

import { createContext, useContext, useMemo, useRef, useState } from "react";
import type { Player } from "@/lib/editor/player";
import type { Clip } from "@/lib/editor/model";
import type { Asset, Project } from "@/lib/types";
import { useAssets } from "@/stores/assets";

/** m:ss.ff timecode (ff = frame at the project's frame rate). */
export function timecode(t: number, fps = 30): string {
  const s = Math.max(0, t);
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const f = Math.floor((s - Math.floor(s)) * fps + 1e-6);
  return `${m}:${String(sec).padStart(2, "0")}.${String(f).padStart(2, "0")}`;
}

export const secs = (t: number) => `${(Math.round(t * 100) / 100).toFixed(2)} s`;

/* ------------------------------ Player context ------------------------------ */

export interface PlayerApi {
  player: Player | null;
  setPlayer: (p: Player | null) => void;
  playing: boolean;
  setPlaying: (on: boolean) => void;
}

export const PlayerContext = createContext<PlayerApi>({ player: null, setPlayer: () => undefined, playing: false, setPlaying: () => undefined });
export const usePlayer = () => useContext(PlayerContext);

export function usePlayerState(): PlayerApi {
  const [player, setPlayer] = useState<Player | null>(null);
  const [playing, setPlaying] = useState(false);
  return useMemo(() => ({ player, setPlayer, playing, setPlaying }), [player, playing]);
}

/* ------------------------------ Media lookups ------------------------------ */

export interface MediaInfo {
  assets: Map<string, Asset>;
  /** Take id → seconds, for narration takes that still exist. */
  takes: Map<string, { duration: number; peaks: number[]; text: string }>;
}

export function useMediaInfo(project: Project): MediaInfo {
  const assets = useAssets((s) => s.assets);
  return useMemo(() => {
    const takes = new Map<string, { duration: number; peaks: number[]; text: string }>();
    for (const seg of project.narration?.segments ?? []) if (seg.take) takes.set(seg.take.id, { duration: seg.take.duration, peaks: seg.take.peaks, text: seg.text });
    return { assets: new Map(assets.map((a) => [a.id, a])), takes };
  }, [assets, project.narration]);
}

/** Length of the clip's source media, or null when it can be any length. */
export function sourceLength(clip: Clip, info: MediaInfo): number | null {
  if (clip.type === "text") return null;
  if (clip.type === "visual") return clip.media === "video" ? (info.assets.get(clip.assetId)?.duration ?? null) : null;
  if (clip.source.kind === "take") return info.takes.get(clip.source.id)?.duration ?? null;
  return info.assets.get(clip.source.id)?.duration ?? null;
}

export function isMissing(clip: Clip, info: MediaInfo): boolean {
  if (clip.type === "text") return false;
  if (clip.type === "visual") return !info.assets.has(clip.assetId);
  return clip.source.kind === "take" ? !info.takes.has(clip.source.id) : !info.assets.has(clip.source.id);
}

export function clipLabel(clip: Clip, info: MediaInfo): string {
  if (clip.type === "text") return clip.text.trim() || "Empty text";
  if (clip.type === "audio") return clip.label || (clip.source.kind === "asset" ? (info.assets.get(clip.source.id)?.name ?? "Audio") : "Narration");
  return info.assets.get(clip.assetId)?.name ?? (clip.media === "video" ? "Video" : "Image");
}

/* ------------------------------ Range with history ------------------------------ */

/**
 * A slider that records one undo step per drag: `onPreview` while dragging,
 * `onCommit` for keyboard changes, and `onEnd` when the pointer is released.
 */
export function useGestureRange(onBegin: () => void, onEnd: () => void) {
  const dragging = useRef(false);
  return {
    dragging,
    handlers: {
      onPointerDown: () => {
        dragging.current = true;
        onBegin();
      },
      onPointerUp: () => {
        if (!dragging.current) return;
        dragging.current = false;
        onEnd();
      },
      onPointerCancel: () => {
        if (!dragging.current) return;
        dragging.current = false;
        onEnd();
      },
    },
  };
}

export function fontFamilyOf(): string {
  if (typeof document === "undefined") return "sans-serif";
  return getComputedStyle(document.body).fontFamily || "sans-serif";
}
