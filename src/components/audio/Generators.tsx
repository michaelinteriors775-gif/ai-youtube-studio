"use client";

import { Dices, KeyRound, Save, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, Field, Spinner, Textarea } from "@/components/ui";
import { useObjectUrl, Waveform } from "@/components/ui/media";
import { generateMusic, generateSfx } from "@/lib/audio/client";
import { BED_LAYERS, BED_MAX, BED_MIN, defaultBed, MOODS, randomSeed, renderBed, renderSfx, SFX_PRESETS, type BedOptions, type MoodId, type Rendered, type SfxOptions, type SfxPreset } from "@/lib/audio/procedural";
import { MUSIC_PROMPT_MAX, MUSIC_SECONDS_MAX, MUSIC_SECONDS_MIN, SFX_DURATION_MAX, SFX_DURATION_MIN, SFX_TEXT_MAX } from "@/lib/audio/protocol";
import { cx, formatDuration } from "@/lib/format";
import type { Asset } from "@/lib/types";
import { useVoiceAvailable } from "@/lib/voice/useVoiceAvailable";
import { useAssets } from "@/stores/assets";
import { toast } from "@/stores/toasts";

export type GenTab = "bed" | "sfx" | "el-sfx" | "el-music";

export interface GenPreset {
  tab: GenTab;
  mood?: MoodId;
  sfx?: SfxPreset;
  text?: string;
  /** Scene the sound is meant for; offered as the "add to edit" position. */
  sceneId?: string | null;
  nonce: number;
}

function Slider({ label, value, min, max, step, format, onChange }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="block text-[12.5px] text-ink-300">
      {label}: <span className="font-mono text-ink-100">{format(value)}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 block w-full accent-[var(--color-ember-500)]" />
    </label>
  );
}

const ON_DEVICE_LICENSE = { kind: "own" as const, author: "", source: "Kiln Studio sound generator (made on this device)", attribution: "", notes: "Synthesised by the studio; no samples or third-party recordings." };

/** Preview of a freshly rendered sound, with Save. */
function Result({ result, name, onSave, saving }: { result: Rendered; name: string; onSave: () => void; saving: boolean }) {
  const url = useObjectUrl(result.wav);
  return (
    <div className="space-y-2 rounded-lg border border-ink-800 bg-ink-900/60 p-3">
      <div className="flex items-center justify-between gap-2 text-[12.5px]">
        <span className="truncate font-medium text-ink-100">{name}</span>
        <span className="font-mono text-ink-400">{result.duration < 60 ? `${result.duration.toFixed(2)} s` : formatDuration(result.duration)}</span>
      </div>
      <Waveform peaks={result.peaks} className="h-10" />
      {url && <audio controls src={url} className="h-9 w-full" aria-label={`Preview of ${name}`} />}
      <Button size="sm" variant="primary" icon={<Save className="size-3.5" />} onClick={onSave} loading={saving}>
        Save to library
      </Button>
    </div>
  );
}

function useSaver(projectId: string, onSaved: (a: Asset, sceneId: string | null) => void) {
  const [saving, setSaving] = useState(false);
  const save = async (blob: Blob, name: string, tags: string[], meta: { duration?: number; waveform?: number[]; license: Asset["license"] }, sceneId: string | null) => {
    setSaving(true);
    try {
      const a = await useAssets.getState().addGenerated(blob, { name, projectId, tags, ...meta });
      toast(`Saved “${name}” to the library.`, "success");
      onSaved(a, sceneId);
      return a;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save the audio.", "error");
      return null;
    } finally {
      setSaving(false);
    }
  };
  return { saving, save };
}

/* --------------------------------- Music bed -------------------------------- */

export function BedGenerator({ projectId, preset, editLength, onSaved }: { projectId: string; preset: GenPreset | null; editLength: number; onSaved: (a: Asset, sceneId: string | null) => void }) {
  const [opts, setOpts] = useState<BedOptions>(() => ({ ...defaultBed(preset?.mood ?? "calm"), duration: editLength > 0 ? Math.min(BED_MAX, Math.max(BED_MIN, Math.ceil(editLength))) : 60 }));
  const [seenPreset, setSeenPreset] = useState(preset?.nonce);
  if (preset?.tab === "bed" && preset.mood && preset.nonce !== seenPreset) {
    setSeenPreset(preset.nonce);
    setOpts((o) => ({ ...defaultBed(preset.mood!), duration: o.duration }));
  }
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ r: Rendered; opts: BedOptions } | null>(null);
  const { saving, save } = useSaver(projectId, onSaved);
  const mood = MOODS.find((m) => m.id === opts.mood)!;
  // Named from what was rendered, not from the controls (which may have changed since).
  const name = result ? `${MOODS.find((m) => m.id === result.opts.mood)!.label} music bed (${formatDuration(result.r.duration)})` : "";

  const run = async (o: BedOptions) => {
    setBusy(true);
    try {
      setResult({ r: await renderBed(o), opts: o });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't render the music.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-[12.5px] text-ink-400">Free, made on this device in a few seconds. Simple instrumental backing — chords, bass, melody notes and drums — that you own outright.</p>
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-ink-200">Mood</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {MOODS.map((m) => (
            <button key={m.id} type="button" aria-pressed={opts.mood === m.id} onClick={() => setOpts((o) => ({ ...defaultBed(m.id), duration: o.duration, seed: o.seed }))} className={cx("rounded-lg border p-2 text-left", opts.mood === m.id ? "border-ember-500 bg-ink-850" : "border-ink-800 hover:border-ink-600")}>
              <span className="block text-[13px] font-medium text-ink-100">{m.label}</span>
              <span className="block text-[11.5px] leading-snug text-ink-400">{m.description}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <Slider label="Length" value={opts.duration} min={BED_MIN} max={BED_MAX} step={1} format={formatDuration} onChange={(v) => setOpts({ ...opts, duration: v })} />
        <Slider label="Tempo" value={opts.tempoShift} min={-20} max={20} step={1} format={(v) => `${mood.bpm + v} BPM`} onChange={(v) => setOpts({ ...opts, tempoShift: v })} />
        <Slider label="Key" value={opts.transpose} min={-6} max={6} step={1} format={(v) => (v === 0 ? "Default" : `${v > 0 ? "+" : ""}${v} semitones`)} onChange={(v) => setOpts({ ...opts, transpose: v })} />
      </div>
      {editLength > 0 && <p className="text-[11.5px] text-ink-500">Your edit is {formatDuration(editLength)} long.</p>}
      <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
        <legend className="mb-1 text-[13px] font-medium text-ink-200">Parts</legend>
        {BED_LAYERS.map((l) => (
          <label key={l.id} className="flex items-center gap-2 text-[12.5px] text-ink-200">
            <input
              type="checkbox"
              checked={opts.layers.includes(l.id)}
              onChange={(e) => setOpts({ ...opts, layers: e.target.checked ? [...opts.layers, l.id] : opts.layers.filter((x) => x !== l.id) })}
              className="size-4 accent-[var(--color-ember-500)]"
            />
            {l.label}
            {l.id === "drums" && mood.drums === "none" && <span className="text-ink-500">(none for this mood)</span>}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={<Sparkles className="size-3.5" />} onClick={() => void run(opts)} loading={busy} disabled={opts.layers.length === 0}>
          Make music
        </Button>
        <Button
          variant="secondary"
          icon={<Dices className="size-3.5" />}
          onClick={() => {
            const next = { ...opts, seed: randomSeed() };
            setOpts(next);
            void run(next);
          }}
          disabled={busy || opts.layers.length === 0}
        >
          Another variation
        </Button>
      </div>
      {result && <Result result={result.r} name={name} saving={saving} onSave={() => void save(result.r.wav, name, ["music", "generated"], { duration: result.r.duration, waveform: result.r.peaks, license: ON_DEVICE_LICENSE }, preset?.sceneId ?? null)} />}
    </div>
  );
}

/* ------------------------------- Sound effects ------------------------------ */

export function SfxGenerator({ projectId, preset, onSaved }: { projectId: string; preset: GenPreset | null; onSaved: (a: Asset, sceneId: string | null) => void }) {
  const initial = SFX_PRESETS.find((p) => p.id === (preset?.sfx ?? "whoosh"))!;
  const [opts, setOpts] = useState<SfxOptions>({ preset: initial.id, duration: initial.default, intensity: 0.6, pitch: 0, seed: randomSeed() });
  const [seenPreset, setSeenPreset] = useState(preset?.nonce);
  if (preset?.tab === "sfx" && preset.sfx && preset.nonce !== seenPreset) {
    setSeenPreset(preset.nonce);
    const p = SFX_PRESETS.find((x) => x.id === preset.sfx)!;
    setOpts((o) => ({ ...o, preset: p.id, duration: p.default }));
  }
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ r: Rendered; opts: SfxOptions } | null>(null);
  const { saving, save } = useSaver(projectId, onSaved);
  const p = SFX_PRESETS.find((x) => x.id === opts.preset)!;
  const name = result ? `${SFX_PRESETS.find((x) => x.id === result.opts.preset)!.label} (${result.r.duration < 1 ? `${Math.round(result.r.duration * 1000)} ms` : `${result.r.duration.toFixed(1)} s`})` : "";

  const run = async (o: SfxOptions) => {
    setBusy(true);
    try {
      setResult({ r: await renderSfx(o), opts: o });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't render the sound.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-[12.5px] text-ink-400">Free, made on this device instantly. Synthesised effects you own outright.</p>
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-ink-200">Effect</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {SFX_PRESETS.map((x) => (
            <button key={x.id} type="button" aria-pressed={opts.preset === x.id} onClick={() => setOpts({ ...opts, preset: x.id, duration: x.default })} className={cx("rounded-lg border p-2 text-left", opts.preset === x.id ? "border-ember-500 bg-ink-850" : "border-ink-800 hover:border-ink-600")}>
              <span className="block text-[13px] font-medium text-ink-100">{x.label}</span>
              <span className="block text-[11.5px] leading-snug text-ink-400">{x.description}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <Slider label="Length" value={opts.duration} min={p.min} max={p.max} step={p.max <= 1 ? 0.01 : 0.1} format={(v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(1)} s`)} onChange={(v) => setOpts({ ...opts, duration: v })} />
        <Slider label="Intensity" value={opts.intensity} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setOpts({ ...opts, intensity: v })} />
        <Slider label="Pitch" value={opts.pitch} min={-12} max={12} step={1} format={(v) => (v === 0 ? "Default" : `${v > 0 ? "+" : ""}${v}`)} onChange={(v) => setOpts({ ...opts, pitch: v })} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={<Sparkles className="size-3.5" />} onClick={() => void run(opts)} loading={busy}>
          Make sound
        </Button>
        <Button
          variant="secondary"
          icon={<Dices className="size-3.5" />}
          onClick={() => {
            const next = { ...opts, seed: randomSeed() };
            setOpts(next);
            void run(next);
          }}
          disabled={busy}
        >
          Another variation
        </Button>
      </div>
      {result && <Result result={result.r} name={name} saving={saving} onSave={() => void save(result.r.wav, name, ["sfx", "generated"], { duration: result.r.duration, waveform: result.r.peaks, license: ON_DEVICE_LICENSE }, preset?.sceneId ?? null)} />}
    </div>
  );
}

/* --------------------------------- ElevenLabs -------------------------------- */

function ElevenSetup({ what }: { what: string }) {
  return (
    <div className="rounded-xl border border-[#4a3a17] bg-amber-900/60 p-4 text-[12.5px] leading-relaxed text-ink-300">
      <p className="flex items-center gap-2 text-[13.5px] font-semibold text-amber-400">
        <KeyRound className="size-4" /> {what} needs ElevenLabs
      </p>
      <p className="mt-1">Add ELEVENLABS_API_KEY on the server to switch this on. The free sound and music generators on the other tabs work without it.</p>
      <Link href="/settings#integrations" className="mt-2 inline-block font-medium text-amber-400 hover:underline">
        Setup instructions →
      </Link>
    </div>
  );
}

function useElevenRun() {
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const run = async <T,>(fn: (signal: AbortSignal) => Promise<T>): Promise<T | null> => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true);
    try {
      return await fn(ac.signal);
    } catch (e) {
      if (!(e instanceof Error && e.message === "Cancelled.")) toast({ tone: "error", title: "ElevenLabs request failed", description: e instanceof Error ? e.message : String(e) });
      return null;
    } finally {
      if (abort.current === ac) abort.current = null;
      setBusy(false);
    }
  };
  return { busy, run, cancel: () => abort.current?.abort() };
}

const aiLicense = (model: string) => ({ kind: "ai-generated" as const, author: "", source: `ElevenLabs (${model})`, attribution: "", notes: "Commercial use depends on your ElevenLabs plan and its terms." });

export function ElevenSfx({ projectId, preset, onSaved }: { projectId: string; preset: GenPreset | null; onSaved: (a: Asset, sceneId: string | null) => void }) {
  const { available, loading } = useVoiceAvailable();
  const [text, setText] = useState(preset?.text ?? "");
  const [seenPreset, setSeenPreset] = useState(preset?.nonce);
  if (preset?.tab === "el-sfx" && preset.nonce !== seenPreset) {
    setSeenPreset(preset.nonce);
    setText(preset.text ?? "");
  }
  const [auto, setAuto] = useState(true);
  const [duration, setDuration] = useState(3);
  const [loop, setLoop] = useState(false);
  const [influence, setInfluence] = useState(0.3);
  const { busy, run, cancel } = useElevenRun();
  const { save } = useSaver(projectId, onSaved);
  if (loading) return <Spinner />;
  if (!available) return <ElevenSetup what="AI sound effects" />;
  const go = () =>
    void run(async (signal) => {
      const { blob } = await generateSfx({ text: text.trim(), duration: auto ? null : duration, loop, influence }, signal);
      const label = text.trim().replace(/\s+/g, " ").slice(0, 60);
      // Saved straight away: the generation has already used credits.
      return save(blob, `SFX — ${label}`, ["sfx", "elevenlabs"], { license: aiLicense("eleven_text_to_sound_v3") }, preset?.sceneId ?? null);
    });
  return (
    <div className="space-y-4">
      <p className="text-[12.5px] text-ink-400">Uses your ElevenLabs credits (their docs list 40 credits per second when you set a length). Each result is saved to the library straight away.</p>
      <Field label="Describe the sound" htmlFor="el-sfx-text" hint={`${text.length}/${SFX_TEXT_MAX}`}>
        <Textarea id="el-sfx-text" rows={3} value={text} onChange={(e) => setText(e.target.value.slice(0, SFX_TEXT_MAX))} placeholder="Heavy wooden door creaking open in a stone hall" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-[12.5px] text-ink-200">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="size-4 accent-[var(--color-ember-500)]" />
            Let ElevenLabs choose the length
          </label>
          {!auto && <Slider label="Length" value={duration} min={SFX_DURATION_MIN} max={SFX_DURATION_MAX} step={0.5} format={(v) => `${v.toFixed(1)} s`} onChange={setDuration} />}
        </div>
        <div className="space-y-2">
          <Slider label="Follow the description" value={influence} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={setInfluence} />
          <label className="flex items-center gap-2 text-[12.5px] text-ink-200">
            <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} className="size-4 accent-[var(--color-ember-500)]" />
            Seamless loop
          </label>
        </div>
      </div>
      <div className="flex gap-2">
        <Button variant="primary" icon={<Sparkles className="size-3.5" />} onClick={go} loading={busy} disabled={!text.trim()}>
          Generate with ElevenLabs
        </Button>
        {busy && (
          <Button variant="ghost" onClick={cancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

export function ElevenMusic({ projectId, preset, editLength, onSaved }: { projectId: string; preset: GenPreset | null; editLength: number; onSaved: (a: Asset, sceneId: string | null) => void }) {
  const { available, loading } = useVoiceAvailable();
  const [prompt, setPrompt] = useState(preset?.text ?? "");
  const [seenPreset, setSeenPreset] = useState(preset?.nonce);
  if (preset?.tab === "el-music" && preset.nonce !== seenPreset) {
    setSeenPreset(preset.nonce);
    setPrompt(preset.text ?? "");
  }
  const [seconds, setSeconds] = useState(() => Math.min(MUSIC_SECONDS_MAX, Math.max(MUSIC_SECONDS_MIN, Math.ceil(editLength) || 60)));
  const [instrumental, setInstrumental] = useState(true);
  const { busy, run, cancel } = useElevenRun();
  const { save } = useSaver(projectId, onSaved);
  if (loading) return <Spinner />;
  if (!available) return <ElevenSetup what="AI music" />;
  const go = () =>
    void run(async (signal) => {
      const { blob } = await generateMusic({ prompt: prompt.trim(), seconds, instrumental }, signal);
      const label = prompt.trim().replace(/\s+/g, " ").slice(0, 50);
      return save(blob, `Music — ${label}`, ["music", "elevenlabs"], { license: aiLicense("music_v2_5") }, preset?.sceneId ?? null);
    });
  return (
    <div className="space-y-4">
      <p className="text-[12.5px] text-ink-400">ElevenLabs Music is for paid ElevenLabs plans and uses your credits. Composing can take a minute or more. Each result is saved to the library straight away.</p>
      <Field label="Describe the music" htmlFor="el-music-text" hint={`${prompt.length}/${MUSIC_PROMPT_MAX}`}>
        <Textarea id="el-music-text" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value.slice(0, MUSIC_PROMPT_MAX))} placeholder="Warm lo-fi hip hop with soft piano and vinyl crackle, relaxed, 80 BPM" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Slider label="Length" value={seconds} min={MUSIC_SECONDS_MIN} max={MUSIC_SECONDS_MAX} step={5} format={formatDuration} onChange={setSeconds} />
        <label className="flex items-center gap-2 self-end text-[12.5px] text-ink-200">
          <input type="checkbox" checked={instrumental} onChange={(e) => setInstrumental(e.target.checked)} className="size-4 accent-[var(--color-ember-500)]" />
          Instrumental (no vocals)
        </label>
      </div>
      <div className="flex gap-2">
        <Button variant="primary" icon={<Sparkles className="size-3.5" />} onClick={go} loading={busy} disabled={!prompt.trim()}>
          Compose with ElevenLabs
        </Button>
        {busy && (
          <Button variant="ghost" onClick={cancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}
