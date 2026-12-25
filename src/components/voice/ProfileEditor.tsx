"use client";

import { Pause, Play, Sparkles, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Dialog, Field, Input, Select, Textarea } from "@/components/ui";
import { VoiceClientError, speak } from "@/lib/voice/client";
import { DEFAULT_VOICE_MODEL, DEFAULT_VOICE_SETTINGS, SPEED_RANGE, VOICE_MODELS, voiceModel, type VoiceSettings, type VoiceSummary } from "@/lib/voice/protocol";
import { useVoiceAvailable } from "@/lib/voice/useVoiceAvailable";
import type { VoiceProfile } from "@/lib/types";
import { useVoices } from "@/stores/voices";
import { toast } from "@/stores/toasts";
import { useAudioPlayer, useBrowserSpeech, useBrowserVoicePref } from "./playback";

export function voiceMeta(v: Pick<VoiceSummary, "gender" | "age" | "accent" | "useCase">): string {
  return [v.gender, v.age, v.accent, v.useCase].filter(Boolean).join(" · ");
}

export type ProfileDraftSource = { profile: VoiceProfile } | { voice: VoiceSummary };

const SAMPLE = "Five hundred years ago, the forest swallowed a city. Today, we finally know where it stood.";

function Range({ label, hint, value, min, max, step, onChange, format }: { label: string; hint: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  const id = `range-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium text-ink-200">
          {label}
        </label>
        <span className="font-mono text-[12px] text-ink-300">{format ? format(value) : value.toFixed(2)}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1.5 w-full accent-[var(--color-ember-500)]" />
      <p className="mt-0.5 text-[11.5px] text-ink-500">{hint}</p>
    </div>
  );
}

/** Create or edit a voice profile: voice + model + settings, with a test sample. */
export function ProfileEditor({ source, onClose, onSaved }: { source: ProfileDraftSource | null; onClose: () => void; onSaved?: (p: VoiceProfile) => void }) {
  return source ? <EditorDialog key={"profile" in source ? source.profile.id : source.voice.id} source={source} onClose={onClose} onSaved={onSaved} /> : null;
}

function EditorDialog({ source, onClose, onSaved }: { source: ProfileDraftSource; onClose: () => void; onSaved?: (p: VoiceProfile) => void }) {
  const existing = "profile" in source ? source.profile : null;
  const voice = "voice" in source ? source.voice : null;
  const create = useVoices((s) => s.create);
  const update = useVoices((s) => s.update);
  const { available } = useVoiceAvailable();
  const player = useAudioPlayer();
  const browser = useBrowserSpeech();
  const pref = useBrowserVoicePref();

  const [name, setName] = useState(existing?.name ?? voice?.name ?? "");
  const [modelId, setModelId] = useState(existing?.modelId ?? DEFAULT_VOICE_MODEL);
  const [settings, setSettings] = useState<VoiceSettings>(existing?.settings ?? DEFAULT_VOICE_SETTINGS);
  const [sample, setSample] = useState(SAMPLE);
  const [sampleBlob, setSampleBlob] = useState<Blob | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => pref.hydrate(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const voiceId = existing?.voiceId ?? voice!.id;
  const voiceName = existing?.voiceName ?? voice!.name;
  const meta = existing?.voiceMeta ?? voiceMeta(voice!);
  const previewUrl = existing?.previewUrl ?? voice?.previewUrl ?? null;
  const set = (patch: Partial<VoiceSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setSampleBlob(null);
  };

  const runTest = async () => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setTesting(true);
    setTestError(null);
    try {
      const r = await speak({ provider: "elevenlabs", voiceId, modelId, text: sample.trim(), settings, seed: Math.floor(Math.random() * 1e9) }, ac.signal);
      setSampleBlob(r.blob);
      void player.play("sample", async () => r.blob);
    } catch (e) {
      if (!(e instanceof VoiceClientError && e.code === "aborted")) setTestError(e instanceof Error ? e.message : "The sample failed.");
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const data = { name: name.trim() || voiceName, provider: "elevenlabs" as const, voiceId, voiceName, voiceMeta: meta, previewUrl, modelId, settings };
      let saved: VoiceProfile;
      if (existing) {
        await update(existing.id, data);
        saved = { ...existing, ...data, updatedAt: Date.now() };
      } else saved = await create(data);
      toast(existing ? "Voice profile updated." : `Voice profile “${saved.name}” saved.`, "success");
      onSaved?.(saved);
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save the profile.", "error");
    } finally {
      setSaving(false);
    }
  };

  const model = voiceModel(modelId);

  return (
    <Dialog
      open
      onClose={onClose}
      title={existing ? "Edit voice profile" : "New voice profile"}
      description="A profile saves a voice with its model and settings so every project can reuse the same sound."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {existing ? "Save changes" : "Save profile"}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-4">
          <Field label="Profile name" htmlFor="vp-name">
            <Input id="vp-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Documentary narrator" />
          </Field>
          <div className="rounded-xl border border-ink-800 bg-ink-850 p-3">
            <div className="flex items-center gap-3">
              <Volume2 className="size-4 shrink-0 text-ember-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium text-ink-50">{voiceName}</p>
                <p className="truncate text-[12px] text-ink-400">{meta || "ElevenLabs voice"}</p>
              </div>
              {previewUrl && (
                <Button size="sm" variant="ghost" icon={player.current === "voice" ? <Pause className="size-3.5" /> : <Play className="size-3.5" />} onClick={() => void player.play("voice", async () => previewUrl)}>
                  Preview
                </Button>
              )}
            </div>
          </div>
          <Field label="Model" htmlFor="vp-model" hint={`${model.hint} Up to ${model.maxChars.toLocaleString()} characters per request.`}>
            <Select
              id="vp-model"
              value={modelId}
              onChange={(e) => {
                setModelId(e.target.value);
                setSampleBlob(null);
              }}
            >
              {VOICE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          {!model.continuity && <p className="text-[12px] text-amber-400">This model is generated sentence by sentence without context from neighbouring sentences, so intonation can vary more between sentences.</p>}
        </div>

        <div className="space-y-4">
          <Range label="Stability" hint="Lower is more expressive; higher is steadier." value={settings.stability} min={0} max={1} step={0.05} onChange={(v) => set({ stability: v })} />
          <Range label="Similarity" hint="How closely the output matches the original voice." value={settings.similarity} min={0} max={1} step={0.05} onChange={(v) => set({ similarity: v })} />
          <Range label="Style" hint="Exaggerates the voice’s style. Keep low for narration." value={settings.style} min={0} max={1} step={0.05} onChange={(v) => set({ style: v })} />
          <Range label="Speed" hint="0.7× to 1.2×." value={settings.speed} min={SPEED_RANGE.min} max={SPEED_RANGE.max} step={0.05} onChange={(v) => set({ speed: v })} format={(v) => `${v.toFixed(2)}×`} />
          <label className="flex items-center gap-2 text-[13px] text-ink-200">
            <input type="checkbox" checked={settings.speakerBoost} onChange={(e) => set({ speakerBoost: e.target.checked })} className="size-4 accent-[var(--color-ember-500)]" />
            Speaker boost <span className="text-[12px] text-ink-500">(closer to the original voice)</span>
          </label>
          <p className="text-[12px] text-ink-500">Pitch can’t be adjusted for ElevenLabs voices; choose a voice with the pitch you want.</p>
        </div>
      </div>

      <div className="mt-5 rounded-xl border border-ink-800 p-3">
        <Field label="Test sentence" htmlFor="vp-sample" hint={available ? `Generating a sample uses about ${sample.trim().length} characters of your ElevenLabs allowance.` : "Add ELEVENLABS_API_KEY to generate samples. The browser voice is free but sounds different."}>
          <Textarea id="vp-sample" rows={2} maxLength={400} value={sample} onChange={(e) => { setSample(e.target.value); setSampleBlob(null); }} />
        </Field>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" icon={<Sparkles className="size-3.5" />} loading={testing} disabled={!available || !sample.trim() || testing} onClick={() => void runTest()}>
            Generate sample
          </Button>
          {sampleBlob && (
            <Button size="sm" variant="ghost" icon={player.current === "sample" ? <Pause className="size-3.5" /> : <Play className="size-3.5" />} onClick={() => void player.play("sample", async () => sampleBlob)}>
              Play sample
            </Button>
          )}
          {browser.supported && (
            <Button
              size="sm"
              variant="ghost"
              icon={<Volume2 className="size-3.5" />}
              onClick={() => (browser.speaking === "sample" ? browser.stop() : void browser.speakAll("sample", [sample], { voiceURI: pref.voiceURI, rate: pref.rate * settings.speed, pitch: pref.pitch }))}
            >
              {browser.speaking === "sample" ? "Stop" : "Browser voice (free preview)"}
            </Button>
          )}
        </div>
        {(testError || player.error) && <p role="alert" className="mt-2 text-[12.5px] text-rose-400">{testError ?? player.error}</p>}
      </div>
    </Dialog>
  );
}
