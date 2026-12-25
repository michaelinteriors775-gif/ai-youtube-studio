"use client";

/**
 * Renders the timeline to a video file in the browser: every frame is drawn
 * with the same compositor as the preview and encoded with WebCodecs
 * (mediabunny muxes it). Audio is mixed offline in chunks. While encoding,
 * the file is written to the browser's private file storage (OPFS) where
 * available, so it isn't built up in memory; the finished file is read back
 * once to save it to the library.
 */

import { newId } from "@/lib/format";
import type { MediaCache } from "./media";
import { MIX_RATE, mixSources, renderMixChunk } from "./mix";
import { timelineDuration, type TimelineDoc, type VisualClip } from "./model";
import { drawFrame, framesNeeded, SIZES, type Frame } from "./render";

export interface ExportSettings {
  resolution: "720p" | "1080p" | "2160p";
  fps: 24 | 30 | 60;
  aspect: "16:9" | "9:16" | "1:1";
}

export interface ExportProgress {
  frame: number;
  frames: number;
  stage: "preparing" | "rendering" | "finishing";
}

export interface ExportResult {
  blob: Blob;
  mime: "video/mp4" | "video/webm";
  width: number;
  height: number;
  duration: number;
  /** Notes about things that were left out (e.g. media that couldn't be read). */
  warnings: string[];
  /** Deletes the scratch file used while encoding. */
  release: () => Promise<void>;
}

export class ExportError extends Error {}

export function canExport(): boolean {
  return typeof window !== "undefined" && typeof window.VideoEncoder === "function" && typeof OfflineAudioContext === "function";
}

const AUDIO_CHUNK = 5; // seconds of audio mixed at a time

interface OpfsFile {
  writable: FileSystemWritableFileStream;
  handle: FileSystemFileHandle;
  name: string;
  dir: FileSystemDirectoryHandle;
}

async function openOpfs(ext: string): Promise<OpfsFile | null> {
  try {
    const dir = await navigator.storage?.getDirectory?.();
    if (!dir) return null;
    // Remove scratch files left by an export that was interrupted.
    for await (const key of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) {
      if (key.startsWith("export-")) await dir.removeEntry(key).catch(() => undefined);
    }
    const name = `export-${newId()}.${ext}`;
    const handle = await dir.getFileHandle(name, { create: true });
    if (typeof handle.createWritable !== "function") return null;
    const writable = await handle.createWritable();
    return { writable, handle, name, dir };
  } catch {
    return null;
  }
}

export async function exportTimeline(opts: {
  doc: TimelineDoc;
  settings: ExportSettings;
  cache: MediaCache;
  fontFamily: string;
  signal?: AbortSignal;
  onProgress?: (p: ExportProgress) => void;
}): Promise<ExportResult> {
  const { doc, settings, cache, signal } = opts;
  if (!canExport()) throw new ExportError("This browser can't encode video. Use a current Chrome, Edge or Safari.");
  const duration = timelineDuration(doc);
  if (duration <= 0) throw new ExportError("The timeline is empty.");
  const [W, H] = SIZES[settings.resolution][settings.aspect];
  const fps = settings.fps;
  const frames = Math.max(1, Math.ceil(duration * fps));
  const warnings: string[] = [];
  const abortCheck = () => {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  };
  opts.onProgress?.({ frame: 0, frames, stage: "preparing" });

  const mb = await import("mediabunny");

  /* ---------- Formats and codecs ---------- */
  let useMp4 = true;
  let videoCodec = await mb.getFirstEncodableVideoCodec(new mb.Mp4OutputFormat().getSupportedVideoCodecs(), { width: W, height: H, frameRate: fps });
  if (!videoCodec) {
    useMp4 = false;
    videoCodec = await mb.getFirstEncodableVideoCodec(new mb.WebMOutputFormat().getSupportedVideoCodecs(), { width: W, height: H, frameRate: fps });
  }
  if (!videoCodec) throw new ExportError(`This browser can't encode ${W}×${H} video${settings.resolution === "2160p" ? ". Try 1080p" : ""}.`);

  const sources = mixSources(doc);
  let audioCodec: Awaited<ReturnType<typeof mb.getFirstEncodableAudioCodec>> = null;
  if (sources.length) {
    const probe = useMp4 ? new mb.Mp4OutputFormat() : new mb.WebMOutputFormat();
    audioCodec = await mb.getFirstEncodableAudioCodec(probe.getSupportedAudioCodecs(), { numberOfChannels: 2, sampleRate: MIX_RATE });
    if (!audioCodec) throw new ExportError("This browser can't encode audio, so the sound can't be exported. Try a current Chrome or Edge.");
  }

  /* ---------- Media ---------- */
  const images = new Map<string, ImageBitmap | null>();
  await Promise.all(
    doc.clips
      .filter((c): c is VisualClip => c.type === "visual" && c.media === "image")
      .map(async (c) => {
        const bmp = await cache.image(c.assetId);
        images.set(c.assetId, bmp);
        if (!bmp) warnings.push(`An image used at ${c.start.toFixed(1)} s is missing and was left out.`);
      }),
  );
  const buffers = new Map<string, AudioBuffer | null>();
  await Promise.all(sources.map(async (s) => buffers.set(s.key, await cache.audioBuffer(s.key))));
  for (const c of doc.clips) {
    if (c.type === "audio" && !buffers.get(`${c.source.kind}:${c.source.id}`)) warnings.push(`The audio “${c.label}” could not be read and was left out.`);
  }
  abortCheck();

  // Which video frames each clip needs, in order, so they can be decoded sequentially.
  const needsByFrame: { clipId: string; time: number }[][] = [];
  const timestamps = new Map<string, number[]>();
  for (let i = 0; i < frames; i++) {
    const needs = framesNeeded(doc, i / fps).filter((n) => n.clip.media === "video");
    needsByFrame.push(needs.map((n) => ({ clipId: n.clip.id, time: n.sourceTime })));
    for (const n of needs) {
      const list = timestamps.get(n.clip.id) ?? [];
      list.push(n.sourceTime);
      timestamps.set(n.clip.id, list);
    }
  }
  const lastUse = new Map<string, number>();
  needsByFrame.forEach((needs, i) => needs.forEach((n) => lastUse.set(n.clipId, i)));

  const inputs = new Map<string, InstanceType<typeof mb.Input> | null>();
  const videoClips = new Map(doc.clips.filter((c): c is VisualClip => c.type === "visual" && c.media === "video").map((c) => [c.id, c]));
  type FrameIter = AsyncGenerator<{ canvas: HTMLCanvasElement | OffscreenCanvas } | null, void, unknown>;
  const iters = new Map<string, FrameIter | null>();
  const current = new Map<string, Frame | null>();

  async function openInput(assetId: string) {
    if (inputs.has(assetId)) return inputs.get(assetId)!;
    const blob = await cache.blob(assetId);
    const input = blob ? new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS }) : null;
    inputs.set(assetId, input);
    return input;
  }

  async function iterFor(clipId: string): Promise<FrameIter | null> {
    if (iters.has(clipId)) return iters.get(clipId)!;
    const clip = videoClips.get(clipId)!;
    let iter: FrameIter | null = null;
    try {
      const input = await openInput(clip.assetId);
      const track = input ? await input.getPrimaryVideoTrack() : null;
      if (track) {
        const end = await track.computeDuration();
        const ts = (timestamps.get(clipId) ?? []).map((t) => Math.max(0, Math.min(t, end - 0.001)));
        const sink = new mb.CanvasSink(track, { poolSize: 3 });
        iter = sink.canvasesAtTimestamps(ts) as FrameIter;
      }
    } catch {
      iter = null;
    }
    if (!iter) warnings.push(`A video used at ${clip.start.toFixed(1)} s could not be read and was left out.`);
    iters.set(clipId, iter);
    return iter;
  }

  /* ---------- Output ---------- */
  const opfs = await openOpfs(useMp4 ? "mp4" : "webm");
  const format = useMp4 ? new mb.Mp4OutputFormat(opfs ? {} : { fastStart: "in-memory" }) : new mb.WebMOutputFormat();
  const bufferTarget = opfs ? null : new mb.BufferTarget();
  const target = opfs ? new mb.StreamTarget(opfs.writable as unknown as WritableStream<{ type: "write"; data: Uint8Array<ArrayBuffer>; position: number }>, { chunked: true }) : bufferTarget!;
  const output = new mb.Output({ format, target });

  const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
  const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!ctx) throw new ExportError("Could not create a drawing surface.");
  const video = new mb.CanvasSource(canvas, { codec: videoCodec, bitrate: mb.QUALITY_HIGH, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: fps });
  const audio = audioCodec ? new mb.AudioBufferSource({ codec: audioCodec, bitrate: mb.QUALITY_HIGH }) : null;
  if (audio) output.addAudioTrack(audio);

  const cleanupOpfs = async () => {
    if (opfs) await opfs.dir.removeEntry(opfs.name).catch(() => undefined);
  };

  try {
    await output.start();
    const frameFor = (clip: VisualClip): Frame | null | "missing" => {
      if (clip.media === "image") {
        const bmp = images.get(clip.assetId);
        return bmp ? { image: bmp, width: bmp.width, height: bmp.height } : "missing";
      }
      return current.get(clip.id) ?? "missing";
    };
    let audioDone = 0;
    for (let i = 0; i < frames; i++) {
      abortCheck();
      const t = i / fps;
      // Keep the audio a little ahead of the video so the muxer can interleave.
      while (audio && audioDone < Math.min(duration, t + AUDIO_CHUNK)) {
        const to = Math.min(duration, audioDone + AUDIO_CHUNK);
        await audio.add(await renderMixChunk(sources, buffers, audioDone, to));
        audioDone = to;
      }
      current.clear();
      for (const n of needsByFrame[i]) {
        const it = await iterFor(n.clipId);
        if (!it) continue;
        const r = await it.next();
        const wc = r.done ? null : r.value;
        current.set(n.clipId, wc ? { image: wc.canvas, width: wc.canvas.width, height: wc.canvas.height } : null);
        if (lastUse.get(n.clipId) === i) await it.return(undefined);
      }
      drawFrame(ctx, W, H, doc, t, frameFor, { fontFamily: opts.fontFamily, showMissing: false });
      await video.add(t, 1 / fps);
      if (i % 3 === 0) opts.onProgress?.({ frame: i, frames, stage: "rendering" });
    }
    opts.onProgress?.({ frame: frames, frames, stage: "finishing" });
    await output.finalize();
  } catch (e) {
    if (output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => undefined);
    await cleanupOpfs();
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw e instanceof ExportError ? e : new ExportError(e instanceof Error ? `Export failed: ${e.message}` : "Export failed.");
  } finally {
    for (const it of iters.values()) await it?.return(undefined).catch(() => undefined);
    for (const input of inputs.values()) input?.dispose();
  }

  const mime = useMp4 ? "video/mp4" : "video/webm";
  let blob: Blob;
  let release = async () => undefined as void;
  if (opfs) {
    // Copy into memory before the scratch file goes: a Blob that points at an
    // OPFS file is stored by reference in IndexedDB and breaks once the file is
    // deleted. Writing to OPFS still keeps the encoder from holding the whole
    // video in memory while it renders.
    const file = await opfs.handle.getFile();
    blob = new Blob([await file.arrayBuffer()], { type: mime });
    release = cleanupOpfs;
  } else {
    if (!bufferTarget?.buffer) throw new ExportError("The encoder produced no output.");
    blob = new Blob([bufferTarget.buffer], { type: mime });
  }
  return { blob, mime, width: W, height: H, duration: frames / fps, warnings: [...new Set(warnings)], release };
}
