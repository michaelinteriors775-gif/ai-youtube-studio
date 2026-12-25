"use client";

import Link from "next/link";
import { KeyRound, Pause, Pencil, Play, Trash2, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { costLabel, StatusDot } from "@/components/settings/IntegrationsPanel";
import { Badge, Button, Dialog, Panel, PanelHeader, Select, Spinner } from "@/components/ui";
import { cx } from "@/lib/format";
import { voiceModel } from "@/lib/voice/protocol";
import { useVoiceAvailable } from "@/lib/voice/useVoiceAvailable";
import type { VoiceProfile } from "@/lib/types";
import { useVoices } from "@/stores/voices";
import { toast } from "@/stores/toasts";
import { useAudioPlayer, useBrowserSpeech, useBrowserVoicePref } from "./playback";
import { ProfileEditor, type ProfileDraftSource } from "./ProfileEditor";
import { VoiceLibrary } from "./VoiceLibrary";

export function VoiceStatus({ className }: { className?: string }) {
  const { available, loading } = useVoiceAvailable();
  if (loading)
    return (
      <span className={cx("inline-flex h-8 items-center gap-2 text-[12px] text-ink-400", className)}>
        <Spinner className="size-3.5" /> Checking voice…
      </span>
    );
  if (!available)
    return (
      <Link href="/settings#integrations" className={cx("inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#4a3a17] bg-amber-900 px-2.5 text-[12px] font-medium text-amber-400 hover:brightness-110", className)}>
        <KeyRound className="size-3.5" /> Set up ElevenLabs
      </Link>
    );
  return (
    <span className={cx("inline-flex h-8 items-center gap-2 rounded-lg border border-ink-700 bg-ink-850 px-2.5 text-[12px] text-ink-200", className)}>
      <StatusDot ok /> ElevenLabs
    </span>
  );
}

/** Shown when no voice provider is configured. Free browser previews still work. */
export function VoiceSetupNotice({ className }: { className?: string }) {
  const { provider } = useVoiceAvailable();
  return (
    <div className={cx("rounded-xl border border-[#4a3a17] bg-amber-900/60 p-4", className)}>
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-400" />
        <div className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-ink-300">
          <p className="text-[13.5px] font-semibold text-amber-400">Narration needs ElevenLabs</p>
          <p className="mt-1">
            Generating voiceovers is switched off until the server has an ElevenLabs API key. You can still split scripts into sentences, edit them, listen with your browser’s built-in voice (free, preview only — it can’t be saved), and export audio you already generated.
          </p>
          {provider && (
            <p className="mt-2 flex flex-wrap items-center gap-2">
              <span className="font-medium text-ink-200">{provider.name}</span>
              <Badge tone={costLabel[provider.cost].tone}>{costLabel[provider.cost].label}</Badge>
              <span className="font-mono text-[11px] text-ink-400">{provider.env.join(" + ")}</span>
            </p>
          )}
          <Link href="/settings#integrations" className="mt-2 inline-block font-medium text-amber-400 hover:underline">
            Setup instructions →
          </Link>
        </div>
      </div>
    </div>
  );
}

export function VoiceHome() {
  const { available, loading } = useVoiceAvailable();
  const load = useVoices((s) => s.load);
  const [editing, setEditing] = useState<ProfileDraftSource | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ProjectPicker module="voice" actions={<VoiceStatus />}>
      <div className="mt-6 space-y-6">
        {!loading && !available && <VoiceSetupNotice />}
        <div className="grid gap-6 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
          <ProfilesPanel available={available} onEdit={(p) => setEditing({ profile: p })} />
          <BrowserVoicePanel />
        </div>
        {available && <VoiceLibrary onUse={setEditing} />}
      </div>
      <ProfileEditor source={editing} onClose={() => setEditing(null)} />
    </ProjectPicker>
  );
}

function ProfilesPanel({ available, onEdit }: { available: boolean; onEdit: (p: VoiceProfile) => void }) {
  const { profiles, loaded, error, remove } = useVoices();
  const player = useAudioPlayer();
  const [confirm, setConfirm] = useState<VoiceProfile | null>(null);

  return (
    <Panel>
      <PanelHeader title="Voice profiles" description="Saved voices with their model and settings, shared by all projects." />
      {error && <p className="px-5 pb-4 text-[13px] text-rose-400">{error}</p>}
      {!loaded ? (
        <div className="mx-5 mb-5 h-20 animate-pulse rounded-lg bg-ink-850" />
      ) : profiles.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-ink-400">{available ? "No profiles yet. Pick a voice from the library below and press “Use this voice”." : "No profiles yet. Once ElevenLabs is set up, pick voices from its library here."}</p>
      ) : (
        <ul className="border-t border-ink-800">
          {profiles.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 border-b border-ink-800 px-5 py-3 last:border-0">
              <button
                type="button"
                disabled={!p.previewUrl}
                onClick={() => void player.play(p.id, async () => p.previewUrl)}
                aria-label={`Preview ${p.voiceName}`}
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink-800 text-ink-100 hover:bg-ink-700 disabled:opacity-40"
              >
                {player.current === p.id ? <Pause className="size-3.5" /> : <Play className="size-3.5 translate-x-px" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium text-ink-50">{p.name}</p>
                <p className="truncate text-[12px] text-ink-400">
                  {p.voiceName}
                  {p.voiceMeta ? ` · ${p.voiceMeta}` : ""} · {voiceModel(p.modelId).label} · {p.settings.speed.toFixed(2)}×
                </p>
              </div>
              <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => onEdit(p)}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => setConfirm(p)} aria-label={`Delete ${p.name}`}>
                <span className="sr-only sm:not-sr-only">Delete</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {player.error && <p className="px-5 py-2 text-[12.5px] text-rose-400">{player.error}</p>}
      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        size="sm"
        title={`Delete “${confirm?.name}”?`}
        description="Projects using this profile keep their generated audio but will ask you to choose a voice before generating more."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const p = confirm;
                setConfirm(null);
                if (p) void remove(p.id).then(() => toast("Voice profile deleted.", "success"));
              }}
            >
              Delete profile
            </Button>
          </>
        }
      />
    </Panel>
  );
}

function BrowserVoicePanel() {
  const browser = useBrowserSpeech();
  const pref = useBrowserVoicePref();
  useEffect(() => pref.hydrate(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Panel>
      <PanelHeader title="Free preview voice" description="Your browser’s built-in speech, for checking pacing at no cost. It sounds robotic, differs per device, and cannot be saved or exported." />
      <div className="space-y-3 px-5 pb-5">
        {!browser.supported ? (
          <p className="text-[13px] text-ink-400">This browser has no speech synthesis.</p>
        ) : (
          <>
            <Select aria-label="Browser voice" value={pref.voiceURI} onChange={(e) => pref.set({ voiceURI: e.target.value })}>
              <option value="">Default voice</option>
              {browser.voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </Select>
            <label className="block text-[12.5px] text-ink-300">
              Rate {pref.rate.toFixed(1)}×
              <input type="range" min={0.5} max={2} step={0.1} value={pref.rate} onChange={(e) => pref.set({ rate: Number(e.target.value) })} className="mt-1 w-full accent-[var(--color-ember-500)]" />
            </label>
            <label className="block text-[12.5px] text-ink-300">
              Pitch {pref.pitch.toFixed(1)}
              <input type="range" min={0} max={2} step={0.1} value={pref.pitch} onChange={(e) => pref.set({ pitch: Number(e.target.value) })} className="mt-1 w-full accent-[var(--color-ember-500)]" />
            </label>
            <Button
              size="sm"
              variant="secondary"
              icon={<Volume2 className="size-3.5" />}
              onClick={() => (browser.speaking ? browser.stop() : void browser.speakAll("test", ["This is the free preview voice. Use it to check pacing before you generate narration."], pref))}
            >
              {browser.speaking ? "Stop" : "Test"}
            </Button>
          </>
        )}
      </div>
    </Panel>
  );
}
