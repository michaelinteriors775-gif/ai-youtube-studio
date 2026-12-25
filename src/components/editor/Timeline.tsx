"use client";

import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Magnet, Minus, Plus, Scissors, Trash2, Type, Volume2, VolumeX, X } from "lucide-react";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { IconButton, Select } from "@/components/ui";
import { cx } from "@/lib/format";
import {
  addClips,
  addTrack,
  clipEnd,
  moveClip,
  moveTrack,
  removeTrack,
  snapPoints,
  snapTime,
  textClip,
  timelineDuration,
  trimClip,
  updateTrack,
  visualClip,
  audioClip,
  type Clip,
  type TimelineDoc,
  type Track,
  type TrackKind,
} from "@/lib/editor/model";
import { useEditor } from "@/stores/editor";
import { clipLabel, isMissing, secs, sourceLength, timecode, usePlayer, type MediaInfo } from "./shared";

const HEAD = 148; // track header width (px)
const ROW: Record<TrackKind, number> = { visual: 58, audio: 46, text: 34 };
const EDGE = 7; // trim handle width (px)
export const ASSET_MIME = "application/x-kiln-asset";

const KIND_STYLE: Record<TrackKind, string> = {
  visual: "bg-azure-900 border-azure-400/60 text-ink-50",
  audio: "bg-sage-900 border-sage-400/60 text-ink-50",
  text: "bg-amber-900 border-amber-400/60 text-ink-50",
};

function niceStep(zoom: number): number {
  // Ruler label every ~80 px.
  const raw = 80 / zoom;
  for (const s of [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]) if (s >= raw) return s;
  return 1200;
}

export function Timeline({ info, fps, onSplit, onDelete, onDuplicate }: { info: MediaInfo; fps: number; onSplit: () => void; onDelete: () => void; onDuplicate: () => void }) {
  const doc = useEditor((s) => s.doc)!;
  const zoom = useEditor((s) => s.zoom);
  const selection = useEditor((s) => s.selection);
  const snapping = useEditor((s) => s.snapping);
  const { commit, select, setZoom, setSnapping } = useEditor.getState();
  const { player } = usePlayer();
  const scroller = useRef<HTMLDivElement>(null);
  const duration = timelineDuration(doc);
  const width = Math.max(600, (duration + 10) * zoom);

  const seekTo = (clientX: number) => {
    const el = scroller.current;
    if (!el || !player) return;
    const x = clientX - el.getBoundingClientRect().left + el.scrollLeft - HEAD;
    player.seek(Math.max(0, x / zoom));
  };

  const onRulerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    seekTo(e.clientX);
    const move = (ev: PointerEvent) => seekTo(ev.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const addText = () => {
    let track = doc.tracks.find((t) => t.kind === "text" && t.role !== "captions") ?? null;
    let next = doc;
    if (!track) {
      next = addTrack(doc, "text");
      track = next.tracks.filter((t) => t.kind === "text").at(-1)!;
    }
    const clip = textClip({ trackId: track.id, start: useEditor.getState().playhead, duration: 3, text: "Your title", style: "title" });
    commit(addClips(next, [clip]), [clip.id]);
  };

  const fit = () => {
    const el = scroller.current;
    if (!el || duration <= 0) return;
    setZoom((el.clientWidth - HEAD - 24) / duration);
  };

  return (
    <section aria-label="Timeline" className="rounded-[var(--radius-panel)] border border-ink-800 bg-ink-900">
      <div className="flex flex-wrap items-center gap-1 border-b border-ink-800 px-2 py-1.5">
        <IconButton label="Split at playhead (S)" onClick={onSplit}>
          <Scissors className="size-4" />
        </IconButton>
        <IconButton label="Duplicate (Ctrl+D)" onClick={onDuplicate} disabled={!selection.length}>
          <Copy className="size-4" />
        </IconButton>
        <IconButton label="Delete (Del)" onClick={onDelete} disabled={!selection.length}>
          <Trash2 className="size-4" />
        </IconButton>
        <span className="mx-1 h-5 w-px bg-ink-800" />
        <IconButton label="Add text at playhead" onClick={addText}>
          <Type className="size-4" />
        </IconButton>
        <Select
          aria-label="Add a track"
          className="h-8 w-auto text-[12.5px]"
          value=""
          onChange={(e) => {
            if (e.target.value) commit(addTrack(doc, e.target.value as TrackKind));
          }}
        >
          <option value="">Add track…</option>
          <option value="visual">Video track</option>
          <option value="audio">Audio track</option>
          <option value="text">Text track</option>
        </Select>
        <button
          type="button"
          aria-pressed={snapping}
          onClick={() => setSnapping(!snapping)}
          className={cx("ml-1 inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px]", snapping ? "bg-ink-800 text-ink-50" : "text-ink-400 hover:text-ink-100")}
        >
          <Magnet className="size-3.5" /> Snap
        </button>
        <div className="ml-auto flex items-center gap-1">
          <IconButton label="Zoom out (-)" onClick={() => setZoom(zoom / 1.5)}>
            <Minus className="size-4" />
          </IconButton>
          <input type="range" aria-label="Timeline zoom" min={8} max={400} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="w-24 accent-[var(--color-ember-500)]" />
          <IconButton label="Zoom in (=)" onClick={() => setZoom(zoom * 1.5)}>
            <Plus className="size-4" />
          </IconButton>
          <button type="button" onClick={fit} className="h-8 rounded-lg px-2.5 text-[12.5px] text-ink-300 hover:bg-ink-800">
            Fit
          </button>
        </div>
      </div>

      <div ref={scroller} className="relative max-h-[46vh] overflow-auto overscroll-contain">
        <div style={{ width: width + HEAD }} className="relative">
          {/* Ruler */}
          <div className="sticky top-0 z-20 flex h-7 border-b border-ink-800 bg-ink-900">
            <div className="sticky left-0 z-10 flex shrink-0 items-center border-r border-ink-800 bg-ink-900 px-2 text-[11px] text-ink-500" style={{ width: HEAD }}>
              {timecode(duration, fps)}
            </div>
            <div className="relative flex-1 cursor-ew-resize touch-none" onPointerDown={onRulerDown} aria-hidden>
              <Ruler zoom={zoom} width={width} />
            </div>
          </div>
          {doc.tracks.map((track, i) => (
            <TrackRow key={track.id} track={track} index={i} doc={doc} info={info} zoom={zoom} width={width} selection={selection} onSeek={seekTo} />
          ))}
          {!doc.tracks.length && <p className="px-4 py-6 text-[13px] text-ink-400">No tracks. Add one above.</p>}
          <PlayheadLine zoom={zoom} />
        </div>
      </div>
      <p className="border-t border-ink-800 px-3 py-1.5 text-[11.5px] text-ink-500">
        Drag clips to move, drag their edges to trim. Drop media from the left panel onto a track. <span className="hidden sm:inline">Press ? for shortcuts.</span>
        {selection.length > 1 && ` ${selection.length} clips selected.`}
        <button type="button" className={cx("ml-2 text-ink-400 underline-offset-2 hover:underline", !selection.length && "hidden")} onClick={() => select([])}>
          Clear selection
        </button>
      </p>
    </section>
  );
}

function Ruler({ zoom, width }: { zoom: number; width: number }) {
  const step = niceStep(zoom);
  const marks: number[] = [];
  for (let t = 0; t * zoom < width; t += step) marks.push(Math.round(t * 1000) / 1000);
  return (
    <>
      {marks.map((t) => (
        <span key={t} className="pointer-events-none absolute top-0 h-full border-l border-ink-700 pl-1 font-mono text-[10px] leading-7 text-ink-500" style={{ left: t * zoom }}>
          {t >= 60 ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}` : step < 1 ? t.toFixed(step < 0.5 ? 2 : 1) : `${t}s`}
        </span>
      ))}
    </>
  );
}

function PlayheadLine({ zoom }: { zoom: number }) {
  const t = useEditor((s) => s.playhead);
  return (
    <div aria-hidden className="pointer-events-none absolute bottom-0 top-0 z-30 w-px bg-ember-500" style={{ left: HEAD + t * zoom }}>
      <div className="absolute -left-[5px] top-0 size-[11px] rotate-45 bg-ember-500" />
    </div>
  );
}

function TrackRow({ track, index, doc, info, zoom, width, selection, onSeek }: { track: Track; index: number; doc: TimelineDoc; info: MediaInfo; zoom: number; width: number; selection: string[]; onSeek: (clientX: number) => void }) {
  const { commit, select } = useEditor.getState();
  const [over, setOver] = useState(false);
  const clips = doc.clips.filter((c) => c.trackId === track.id);
  const h = ROW[track.kind];

  const accepts = (kind: string | undefined) => (track.kind === "visual" ? kind === "image" || kind === "video" : track.kind === "audio" ? kind === "audio" : false);

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setOver(false);
    const id = e.dataTransfer.getData(ASSET_MIME);
    const asset = id ? info.assets.get(id) : undefined;
    if (!asset || !accepts(asset.kind)) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const start = Math.max(0, (e.clientX - rect.left) / zoom);
    const clip =
      asset.kind === "audio"
        ? audioClip({ trackId: track.id, source: { kind: "asset", id: asset.id }, start, duration: asset.duration ?? 5, label: asset.name })
        : visualClip({ trackId: track.id, assetId: asset.id, media: asset.kind === "video" ? "video" : "image", start, duration: asset.kind === "video" ? (asset.duration ?? 5) : 5 });
    commit(addClips(doc, [clip]), [clip.id]);
  };

  const label = track.kind === "visual" ? "Video track" : track.kind === "audio" ? "Audio track" : "Text track";
  return (
    <div className="flex border-b border-ink-800/70" style={{ height: h }} data-track-id={track.id} data-track-kind={track.kind}>
      <div className="sticky left-0 z-10 flex shrink-0 items-center gap-0.5 border-r border-ink-800 bg-ink-900 pl-2 pr-1" style={{ width: HEAD }}>
        <span className={cx("min-w-0 flex-1 truncate text-[12px]", track.hidden || track.muted ? "text-ink-500" : "text-ink-200")} title={`${label}: ${track.name}`}>
          {track.name}
        </span>
        {track.kind === "audio" ? (
          <TinyButton label={track.muted ? `Unmute ${track.name}` : `Mute ${track.name}`} onClick={() => commit(updateTrack(doc, track.id, { muted: !track.muted }))}>
            {track.muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
          </TinyButton>
        ) : (
          <TinyButton label={track.hidden ? `Show ${track.name}` : `Hide ${track.name}`} onClick={() => commit(updateTrack(doc, track.id, { hidden: !track.hidden }))}>
            {track.hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          </TinyButton>
        )}
        <TrackMenu track={track} index={index} doc={doc} />
      </div>
      <div
        className={cx("relative shrink-0", over && "bg-ember-500/10")}
        style={{ width }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget && e.button === 0) {
            select([]);
            onSeek(e.clientX);
          }
        }}
        onDragOver={(e) => {
          if ([...e.dataTransfer.types].includes(ASSET_MIME)) {
            e.preventDefault();
            setOver(true);
          }
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        {clips.map((c) => (
          <ClipBlock key={c.id} clip={c} track={track} info={info} zoom={zoom} height={h} selected={selection.includes(c.id)} />
        ))}
      </div>
    </div>
  );
}

function TinyButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="flex size-6 shrink-0 items-center justify-center rounded text-ink-400 hover:bg-ink-800 hover:text-ink-100">
      {children}
    </button>
  );
}

function TrackMenu({ track, index, doc }: { track: Track; index: number; doc: TimelineDoc }) {
  const { commit } = useEditor.getState();
  const count = doc.clips.filter((c) => c.trackId === track.id).length;
  return (
    <>
      <TinyButton label={`Move ${track.name} up`} onClick={() => commit(moveTrack(doc, track.id, -1))}>
        <ArrowUp className={cx("size-3.5", index === 0 && "opacity-30")} />
      </TinyButton>
      <TinyButton label={`Move ${track.name} down`} onClick={() => commit(moveTrack(doc, track.id, 1))}>
        <ArrowDown className={cx("size-3.5", index === doc.tracks.length - 1 && "opacity-30")} />
      </TinyButton>
      <TinyButton
        label={`Remove ${track.name}${count ? ` and its ${count} clip${count === 1 ? "" : "s"}` : ""}`}
        onClick={() => commit(removeTrack(doc, track.id))}
      >
        <X className="size-3.5" />
      </TinyButton>
    </>
  );
}

function Waveform({ peaks, className }: { peaks: number[]; className?: string }) {
  if (!peaks.length) return null;
  const n = peaks.length;
  const d = peaks.map((p, i) => `M${i} ${10 - p * 9}V${10 + p * 9}`).join("");
  return (
    <svg viewBox={`0 0 ${n} 20`} preserveAspectRatio="none" aria-hidden className={cx("pointer-events-none absolute inset-x-1 bottom-0.5 top-4 opacity-60", className)}>
      <path d={d} stroke="currentColor" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function ClipBlock({ clip, track, info, zoom, height, selected }: { clip: Clip; track: Track; info: MediaInfo; zoom: number; height: number; selected: boolean }) {
  const { beginGesture, preview, endGesture, select } = useEditor.getState();
  const missing = isMissing(clip, info);
  const label = clipLabel(clip, info);
  const w = Math.max(3, clip.duration * zoom);
  const srcLen = sourceLength(clip, info);
  const holds = clip.type === "visual" && clip.media === "video" && srcLen !== null && clip.in + clip.duration > srcLen + 0.05;

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const rect = el.getBoundingClientRect();
    const local = e.clientX - rect.left;
    const mode = local < EDGE && w > EDGE * 3 ? "start" : local > rect.width - EDGE && w > EDGE * 3 ? "end" : "move";
    const state = useEditor.getState();
    const base = state.doc!;
    const already = state.selection.includes(clip.id);
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      select(already ? state.selection.filter((id) => id !== clip.id) : [...state.selection, clip.id]);
      return;
    }
    if (!already) select([clip.id]);
    const startX = e.clientX;
    const points = state.snapping ? snapPoints(base, new Set([clip.id]), state.playhead) : [];
    const threshold = 8 / zoom;
    let moved = false;
    beginGesture();

    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / zoom;
      if (!moved && Math.abs(ev.clientX - startX) < 3) return;
      moved = true;
      if (mode === "move") {
        let start = Math.max(0, clip.start + dt);
        if (points.length) {
          const s1 = snapTime(start, points, threshold);
          const s2 = snapTime(start + clip.duration, points, threshold) - clip.duration;
          start = Math.abs(s1 - start) <= Math.abs(s2 - start) ? s1 : s2;
        }
        // Vertical: the row under the pointer, if it holds the same kind of clip.
        const row = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-track-id]");
        const target = row?.dataset.trackKind === track.kind ? row.dataset.trackId : undefined;
        preview(moveClip(base, clip.id, start, target));
      } else {
        let t = (mode === "start" ? clip.start : clipEnd(clip)) + dt;
        if (points.length) t = snapTime(t, points, threshold);
        preview(trimClip(base, clip.id, mode, t, srcLen));
      }
    };
    const onUp = () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      endGesture();
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
  };

  const peaks = clip.type === "audio" ? (clip.source.kind === "take" ? (info.takes.get(clip.source.id)?.peaks ?? []) : (info.assets.get(clip.source.id)?.waveform ?? [])) : [];
  const kindName = clip.type === "visual" ? (clip.media === "video" ? "Video clip" : "Image clip") : clip.type === "audio" ? "Audio clip" : "Text";

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${kindName}: ${label}, ${secs(clip.start)} to ${secs(clipEnd(clip))}${missing ? ", media missing" : ""}`}
      title={`${label}\n${secs(clip.start)} – ${secs(clipEnd(clip))}${holds ? "\nHolds its last frame past the end of the video" : ""}${missing ? "\nMedia missing from this browser" : ""}`}
      onPointerDown={onPointerDown}
      onKeyDown={(e) => {
        if (e.key === "Enter") select([clip.id]);
      }}
      className={cx(
        "group absolute top-1 cursor-grab touch-none select-none overflow-hidden rounded-md border px-1.5 text-[11px] leading-tight focus-visible:outline-2 focus-visible:outline-ember-400 active:cursor-grabbing",
        KIND_STYLE[track.kind],
        missing && "border-rose-400 bg-rose-900 text-rose-400",
        selected && "ring-2 ring-ember-400",
        (track.hidden || track.muted) && "opacity-50",
      )}
      style={{ left: clip.start * zoom, width: w, height: height - 8 }}
    >
      <span className="pointer-events-none absolute inset-y-0 left-0 w-[7px] cursor-ew-resize bg-white/0 group-hover:bg-white/15" />
      <span className="pointer-events-none absolute inset-y-0 right-0 w-[7px] cursor-ew-resize bg-white/0 group-hover:bg-white/15" />
      <span className="pointer-events-none relative block truncate pt-1 font-medium">
        {missing ? "Missing · " : ""}
        {label}
      </span>
      {clip.type === "visual" && height > 40 && (
        <span className="pointer-events-none relative block truncate text-[10px] opacity-70">
          {clip.media === "video" ? "Video" : clip.motion ? "Image · pan & zoom" : "Image"}
          {clip.transition.kind !== "none" ? ` · ${clip.transition.kind}` : ""}
          {holds ? " · holds last frame" : ""}
        </span>
      )}
      {clip.type === "audio" && <Waveform peaks={peaks} />}
    </div>
  );
}
