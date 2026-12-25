"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { create } from "zustand";
import { cx } from "@/lib/format";

/* ------------------------------------ Waveform ----------------------------------- */

/** Bar waveform from normalised peaks; click or use arrow keys to seek when `onSeek` is given. */
export function Waveform({ peaks, progress = 0, onSeek, className, label = "Waveform" }: { peaks: number[]; progress?: number; onSeek?: (fraction: number) => void; className?: string; label?: string }) {
  const n = Math.max(1, peaks.length);
  const bars = peaks.length ? peaks : [0];
  const svg = (
    <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" className="size-full" aria-hidden>
      {bars.map((p, i) => {
        const h = Math.max(4, p * 100);
        return <rect key={i} x={i + 0.15} width={0.7} y={(100 - h) / 2} height={h} rx={0.3} className={i / n < progress ? "fill-ember-400" : "fill-ink-600"} />;
      })}
    </svg>
  );
  if (!onSeek) return <div className={cx("h-8", className)}>{svg}</div>;
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      className={cx("h-8 cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-ember-400", className)}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onSeek(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") onSeek(Math.min(1, progress + 0.05));
        if (e.key === "ArrowLeft") onSeek(Math.max(0, progress - 0.05));
      }}
    >
      {svg}
    </div>
  );
}

/* ---------------------------------- Single player --------------------------------- */

/**
 * One <audio> element for a whole page, so starting a take stops the previous
 * one. `play(key, load)` toggles when the same key is playing.
 */
export function useAudioPlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const release = () => {
    if (url.current?.startsWith("blob:")) URL.revokeObjectURL(url.current);
    url.current = null;
  };

  const stop = useCallback(() => {
    audio.current?.pause();
    setCurrent(null);
    setProgress(0);
  }, []);

  const play = useCallback(async (key: string, load: () => Promise<Blob | string | null>) => {
    setError(null);
    if (!audio.current) {
      const a = new Audio();
      a.ontimeupdate = () => setProgress(a.duration ? a.currentTime / a.duration : 0);
      a.onended = () => {
        setCurrent(null);
        setProgress(0);
      };
      a.onerror = () => {
        setCurrent(null);
        setError("This audio could not be played.");
      };
      audio.current = a;
    }
    const a = audio.current;
    if (current === key && !a.paused) {
      a.pause();
      setCurrent(null);
      return;
    }
    a.pause();
    setCurrent(key);
    setProgress(0);
    try {
      const src = await load();
      if (!src) throw new Error("The audio for this take is missing. Generate it again.");
      release();
      url.current = typeof src === "string" ? src : URL.createObjectURL(src);
      a.src = url.current;
      await a.play();
    } catch (e) {
      setCurrent(null);
      setError(e instanceof Error && e.name !== "AbortError" ? e.message : null);
    }
  }, [current]);

  const seek = useCallback((fraction: number) => {
    const a = audio.current;
    if (a?.duration) a.currentTime = fraction * a.duration;
  }, []);

  useEffect(
    () => () => {
      audio.current?.pause();
      release();
    },
    [],
  );

  return { current, progress, error, play, stop, seek };
}

/* ---------------------------------- Browser speech -------------------------------- */

const noopSubscribe = () => () => {};
const hasSpeech = () => typeof window !== "undefined" && "speechSynthesis" in window;

function subscribeVoices(cb: () => void) {
  if (typeof speechSynthesis === "undefined") return () => {};
  speechSynthesis.addEventListener("voiceschanged", cb);
  return () => speechSynthesis.removeEventListener("voiceschanged", cb);
}
let voiceSnapshot: SpeechSynthesisVoice[] = [];
function getVoices() {
  if (typeof speechSynthesis === "undefined") return voiceSnapshot;
  const v = speechSynthesis.getVoices();
  if (v.length !== voiceSnapshot.length) voiceSnapshot = v;
  return voiceSnapshot;
}
const noVoices: SpeechSynthesisVoice[] = [];

/**
 * Free previews with the browser's built-in voices (Web Speech API). This audio
 * cannot be recorded or exported, and voices differ between devices.
 */
export function useBrowserSpeech() {
  const voices = useSyncExternalStore(subscribeVoices, getVoices, () => noVoices);
  // Server render says "unsupported"; the browser answers after hydration, so markup matches.
  const supported = useSyncExternalStore(noopSubscribe, hasSpeech, () => false);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const queue = useRef(0);

  const stop = useCallback(() => {
    queue.current++;
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    setSpeaking(null);
  }, []);

  /** Reads texts in order; returns when finished or stopped. */
  const speakAll = useCallback(
    async (key: string, texts: string[], opts: { voiceURI?: string; rate?: number; pitch?: number; lang?: string } = {}) => {
      if (typeof speechSynthesis === "undefined") return;
      speechSynthesis.cancel();
      const run = ++queue.current;
      setSpeaking(key);
      const voice = voices.find((v) => v.voiceURI === opts.voiceURI) ?? voices.find((v) => opts.lang && v.lang.toLowerCase().startsWith(opts.lang.toLowerCase())) ?? null;
      for (const text of texts) {
        if (queue.current !== run) return;
        await new Promise<void>((resolve) => {
          const u = new SpeechSynthesisUtterance(text);
          if (voice) u.voice = voice;
          u.rate = opts.rate ?? 1;
          u.pitch = opts.pitch ?? 1;
          u.onend = () => resolve();
          u.onerror = () => resolve();
          speechSynthesis.speak(u);
        });
      }
      if (queue.current === run) setSpeaking(null);
    },
    [voices],
  );

  useEffect(() => () => stop(), [stop]);

  return { supported, voices, speaking, speakAll, stop };
}

/* ------------------------------ Browser voice settings ----------------------------- */

const PREVIEW_KEY = "kiln.browserVoice";

interface PreviewPref {
  voiceURI: string;
  rate: number;
  pitch: number;
}

interface PreviewPrefState extends PreviewPref {
  hydrated: boolean;
  set: (patch: Partial<PreviewPref>) => void;
  hydrate: () => void;
}

/** Browser-preview voice, rate and pitch, remembered in this browser. */
export const useBrowserVoicePref = create<PreviewPrefState>((set, get) => ({
  voiceURI: "",
  rate: 1,
  pitch: 1,
  hydrated: false,
  set: (patch) => {
    const next = { voiceURI: get().voiceURI, rate: get().rate, pitch: get().pitch, ...patch };
    try {
      localStorage.setItem(PREVIEW_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    set(next);
  },
  hydrate: () => {
    if (get().hydrated) return;
    try {
      const v = JSON.parse(localStorage.getItem(PREVIEW_KEY) ?? "{}") as Partial<PreviewPref>;
      const num = (n: unknown, min: number, max: number, d: number) => (typeof n === "number" && n >= min && n <= max ? n : d);
      set({ voiceURI: typeof v.voiceURI === "string" ? v.voiceURI : "", rate: num(v.rate, 0.5, 2, 1), pitch: num(v.pitch, 0, 2, 1), hydrated: true });
    } catch {
      set({ hydrated: true });
    }
  },
}));
