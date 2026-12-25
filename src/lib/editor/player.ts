"use client";

/**
 * Live preview: draws the timeline onto a canvas, keeps one muted <video>
 * per video clip in step with the playhead, and plays the mix through Web
 * Audio (the same mix the export renders).
 */

import type { MediaCache } from "./media";
import { audioKey, mixSources, scheduleMix } from "./mix";
import { timelineDuration, type TimelineDoc, type VisualClip } from "./model";
import { drawFrame, framesNeeded, type Frame } from "./render";

const DRIFT = 0.25;

export class Player {
  private doc: TimelineDoc;
  private ctx2d: CanvasRenderingContext2D;
  private videos = new Map<string, HTMLVideoElement>();
  private audioCtx: AudioContext | null = null;
  private nodes: AudioBufferSourceNode[] = [];
  private raf = 0;
  private playing = false;
  private origin = { time: 0, ctx: 0, perf: 0 };
  /** Bumped on every audio (re)start so a slow decode can't schedule stale audio. */
  private audioToken = 0;
  private _time = 0;
  private missing = new Set<string>();
  private disposed = false;
  onTime: (t: number) => void = () => undefined;
  onEnded: () => void = () => undefined;

  constructor(
    private canvas: HTMLCanvasElement,
    private cache: MediaCache,
    doc: TimelineDoc,
    private fontFamily: string,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not create a drawing surface.");
    this.ctx2d = ctx;
    this.doc = doc;
    void this.prepare();
  }

  get time() {
    return this._time;
  }
  get isPlaying() {
    return this.playing;
  }

  /** Loads images and audio the timeline uses, then redraws. */
  private async prepare() {
    const doc = this.doc;
    const work: Promise<unknown>[] = [];
    for (const c of doc.clips) {
      if (c.type === "visual" && c.media === "image") work.push(this.cache.image(c.assetId).then((b) => (b ? this.missing.delete(c.assetId) : this.missing.add(c.assetId))));
      if (c.type === "visual" && c.media === "video") work.push(this.cache.blob(c.assetId).then((b) => (b ? this.missing.delete(c.assetId) : this.missing.add(c.assetId))));
      if (c.type === "audio" || (c.type === "visual" && c.media === "video")) work.push(this.cache.audioBuffer(audioKey(c)));
    }
    await Promise.all(work);
    if (!this.disposed) this.draw();
  }

  setDoc(doc: TimelineDoc) {
    const wasPlaying = this.playing;
    if (wasPlaying) this.restartClock(this.now());
    this.doc = doc;
    // Drop video elements for clips that no longer exist.
    const ids = new Set(doc.clips.map((c) => c.id));
    for (const [id, el] of this.videos) {
      if (!ids.has(id)) {
        el.pause();
        el.removeAttribute("src");
        el.load();
        this.videos.delete(id);
      }
    }
    void this.prepare();
    if (wasPlaying) void this.startAudio();
    else this.draw();
  }

  setFont(font: string) {
    this.fontFamily = font;
  }

  private video(clip: VisualClip): HTMLVideoElement {
    let el = this.videos.get(clip.id);
    if (!el) {
      el = document.createElement("video");
      el.muted = true;
      el.playsInline = true;
      el.preload = "auto";
      el.addEventListener("seeked", () => !this.playing && this.draw());
      el.addEventListener("loadeddata", () => !this.playing && this.draw());
      this.videos.set(clip.id, el);
      void this.cache.videoUrl(clip.assetId).then((url) => {
        if (url && el && !this.disposed) el.src = url;
      });
    }
    return el;
  }

  private frameFor = (clip: VisualClip): Frame | null | "missing" => {
    if (this.missing.has(clip.assetId)) return "missing";
    if (clip.media === "image") {
      const bmp = this.cache.bitmaps.get(clip.assetId);
      if (bmp === undefined) return null;
      return bmp ? { image: bmp, width: bmp.width, height: bmp.height } : "missing";
    }
    const el = this.videos.get(clip.id);
    if (!el || el.readyState < 2 || !el.videoWidth) return null;
    return { image: el, width: el.videoWidth, height: el.videoHeight };
  };

  /** Brings video elements to the right source time for t. */
  private syncVideos(t: number) {
    const needs = framesNeeded(this.doc, t);
    const active = new Set<string>();
    for (const n of needs) {
      if (n.clip.media !== "video") continue;
      active.add(n.clip.id);
      const el = this.video(n.clip);
      const end = Number.isFinite(el.duration) ? el.duration : Infinity;
      const target = Math.max(0, Math.min(n.sourceTime, end - 0.04));
      if (this.playing && n.sourceTime < end - 0.05) {
        if (Math.abs(el.currentTime - target) > DRIFT) el.currentTime = target;
        if (el.paused) void el.play().catch(() => undefined);
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - target) > 0.02 && el.readyState >= 1) el.currentTime = target;
      }
    }
    // Pause others; get the next clips ready at their in-points.
    for (const c of this.doc.clips) {
      if (c.type !== "visual" || c.media !== "video" || active.has(c.id)) continue;
      const soon = c.start > t && c.start - t < 1.5;
      const el = this.videos.get(c.id) ?? (soon ? this.video(c) : null);
      if (!el) continue;
      if (!el.paused) el.pause();
      if (soon && el.readyState >= 1 && Math.abs(el.currentTime - c.in) > 0.05) el.currentTime = c.in;
    }
  }

  draw() {
    if (this.disposed) return;
    const { width, height } = this.canvas;
    this.syncVideos(this._time);
    drawFrame(this.ctx2d, width, height, this.doc, this._time, this.frameFor, { fontFamily: this.fontFamily, showMissing: true });
  }

  seek(t: number) {
    this._time = Math.max(0, t);
    if (this.playing) {
      this.restartClock(this._time);
      void this.startAudio();
    }
    this.draw();
    this.onTime(this._time);
  }

  /** Keeps time from `t` on the wall clock until the audio is scheduled. */
  private restartClock(t: number) {
    this.stopAudio();
    this.origin = { time: t, ctx: Infinity, perf: performance.now() };
  }

  private async startAudio() {
    const token = ++this.audioToken;
    this.audioCtx ??= new AudioContext({ latencyHint: "playback" });
    if (this.audioCtx.state === "suspended") await this.audioCtx.resume().catch(() => undefined);
    const sources = mixSources(this.doc);
    await Promise.all(sources.map((s) => this.cache.audioBuffer(s.key)));
    if (!this.playing || token !== this.audioToken) return;
    // Continue from wherever the wall clock has got to while decoding.
    const from = this.now();
    const when = this.audioCtx.currentTime + 0.05;
    this.origin = { time: from, ctx: when, perf: performance.now() + 50 };
    this.nodes = scheduleMix(this.audioCtx, sources, this.cache.decoded, from, timelineDuration(this.doc) + 0.1, when);
  }

  private stopAudio() {
    for (const n of this.nodes) {
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
      n.disconnect();
    }
    this.nodes = [];
  }

  private now(): number {
    if (this.audioCtx && this.nodes.length) return this.origin.time + Math.max(0, this.audioCtx.currentTime - this.origin.ctx);
    return this.origin.time + Math.max(0, (performance.now() - this.origin.perf) / 1000);
  }

  play() {
    if (this.playing) return;
    const end = timelineDuration(this.doc);
    if (end <= 0) return;
    if (this._time >= end - 0.05) this._time = 0;
    this.playing = true;
    this.restartClock(this._time);
    void this.startAudio();
    const tick = () => {
      if (!this.playing) return;
      this._time = this.now();
      if (this._time >= timelineDuration(this.doc)) {
        this._time = timelineDuration(this.doc);
        this.pause();
        this.onEnded();
      }
      this.draw();
      this.onTime(this._time);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  pause() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.stopAudio();
    for (const el of this.videos.values()) el.pause();
    this.draw();
  }

  /** Asset ids whose media is missing from this browser. */
  missingAssets(): Set<string> {
    return new Set(this.missing);
  }

  dispose() {
    this.disposed = true;
    this.pause();
    for (const el of this.videos.values()) {
      el.removeAttribute("src");
      el.load();
    }
    this.videos.clear();
    void this.audioCtx?.close().catch(() => undefined);
  }
}
