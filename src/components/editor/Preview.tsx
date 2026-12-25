"use client";

import { Pause, Play, SkipBack, SkipForward, StepBack, StepForward } from "lucide-react";
import { useEffect, useRef } from "react";
import { IconButton } from "@/components/ui";
import type { MediaCache } from "@/lib/editor/media";
import { timelineDuration } from "@/lib/editor/model";
import { Player } from "@/lib/editor/player";
import { useEditor } from "@/stores/editor";
import { fontFamilyOf, timecode, usePlayer } from "./shared";

const PREVIEW: Record<string, [number, number]> = { "16:9": [960, 540], "9:16": [540, 960], "1:1": [720, 720] };

export function Preview({ cache, aspect, fps }: { cache: MediaCache; aspect: "16:9" | "9:16" | "1:1"; fps: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { player, setPlayer, playing, setPlaying } = usePlayer();
  const doc = useEditor((s) => s.doc);
  const [w, h] = PREVIEW[aspect];

  // One player per canvas size; it outlives document edits.
  useEffect(() => {
    const canvas = canvasRef.current;
    const initial = useEditor.getState().doc;
    if (!canvas || !initial) return;
    const p = new Player(canvas, cache, initial, fontFamilyOf());
    p.onTime = (t) => useEditor.getState().setPlayhead(t);
    p.onEnded = () => setPlaying(false);
    p.seek(useEditor.getState().playhead);
    setPlayer(p);
    return () => {
      p.dispose();
      setPlayer(null);
      setPlaying(false);
    };
  }, [cache, w, h, setPlayer, setPlaying]);

  useEffect(() => {
    if (player && doc) player.setDoc(doc);
  }, [player, doc]);

  // Redraw once web fonts are ready so text uses the right face.
  useEffect(() => {
    if (!player || typeof document === "undefined" || !document.fonts) return;
    void document.fonts.ready.then(() => {
      player.setFont(fontFamilyOf());
      player.draw();
    });
  }, [player]);

  const duration = doc ? timelineDuration(doc) : 0;
  const toggle = () => {
    if (!player) return;
    if (player.isPlaying) {
      player.pause();
      setPlaying(false);
    } else {
      player.play();
      setPlaying(player.isPlaying);
    }
  };
  const step = (d: number) => player?.seek(Math.max(0, Math.min(duration, player.time + d)));

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-[var(--radius-panel)] border border-ink-800 bg-black p-2">
        <canvas
          ref={canvasRef}
          width={w}
          height={h}
          aria-label="Video preview"
          className="max-h-[52vh] max-w-full rounded-sm bg-black"
          style={{ aspectRatio: `${w} / ${h}` }}
          onClick={toggle}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <IconButton label="Go to start (Home)" onClick={() => player?.seek(0)}>
          <SkipBack className="size-4" />
        </IconButton>
        <IconButton label="Back one frame (←)" onClick={() => step(-1 / fps)}>
          <StepBack className="size-4" />
        </IconButton>
        <button
          type="button"
          onClick={toggle}
          disabled={!duration}
          aria-label={playing ? "Pause (Space)" : "Play (Space)"}
          className="flex size-9 items-center justify-center rounded-full bg-ember-500 text-ink-950 hover:bg-ember-400 disabled:opacity-40"
        >
          {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
        </button>
        <IconButton label="Forward one frame (→)" onClick={() => step(1 / fps)}>
          <StepForward className="size-4" />
        </IconButton>
        <IconButton label="Go to end (End)" onClick={() => player?.seek(duration)}>
          <SkipForward className="size-4" />
        </IconButton>
        <TimeReadout fps={fps} duration={duration} />
      </div>
    </div>
  );
}

function TimeReadout({ fps, duration }: { fps: number; duration: number }) {
  const t = useEditor((s) => s.playhead);
  return (
    <span className="ml-auto font-mono text-[12px] tabular-nums text-ink-300" aria-live="off">
      {timecode(t, fps)} <span className="text-ink-500">/ {timecode(duration, fps)}</span>
    </span>
  );
}
