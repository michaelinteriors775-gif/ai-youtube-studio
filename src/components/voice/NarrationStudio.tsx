"use client";

import Link from "next/link";
import { AlertTriangle, Download, FileAudio, ListRestart, Pause, Play, RotateCcw, Sparkles, Square, Trash2, Volume2, X } from "lucide-react";
import { Fragment, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackToProject, ProjectScoped } from "@/components/projects/ProjectScoped";
import { SaveIndicator } from "@/components/script/ScriptStudio";
import { Badge, Button, ButtonLink, Dialog, EmptyState, Meter, Page, Panel, Select, Textarea } from "@/components/ui";
import { takeRepo } from "@/lib/db";
import { normalizeStoryboard } from "@/lib/docs";
import { downloadBlob, safeFilename } from "@/lib/download";
import { cx, formatBytes, formatDuration, newId } from "@/lib/format";
import type { NarrationDoc, NarrationSegment, NarrationTake, PauseStyle, Project } from "@/lib/types";
import { useDocDraft } from "@/lib/useDocDraft";
import { decodeAudio, joinTakes, peaks } from "@/lib/voice/audio";
import { speak, VoiceClientError } from "@/lib/voice/client";
import { buildSegments, narrationStats, neighbours, normalizeNarration, PAUSE_LABELS, PAUSES, reconcile, sourceUpdatedAt, takeState, voiceKey, type TakeState } from "@/lib/voice/narration";
import { voiceModel } from "@/lib/voice/protocol";
import { useVoiceAvailable } from "@/lib/voice/useVoiceAvailable";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { useVoices } from "@/stores/voices";
import { useAudioPlayer, useBrowserSpeech, useBrowserVoicePref, Waveform } from "./playback";
import { VoiceSetupNotice, VoiceStatus } from "./VoiceHome";

export function NarrationStudio({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectScoped id={id} backHref="/voice" backLabel="Choose another project">
      {(project) => <Narration key={project.id} project={project} />}
    </ProjectScoped>
  );
}

/** Errors that would fail every remaining sentence too, so the run stops. */
const FATAL = new Set(["auth", "credits", "forbidden", "not_configured", "not_found", "network", "unreachable"]);
/** Above this many characters, generating asks for confirmation first. */
const CONFIRM_CHARS = 1500;
const CONCURRENCY = 2;

interface Run {
  done: number;
  total: number;
  failed: number;
  chars: number;
}

interface Mix {
  label: string;
  wav: Blob;
  url: string;
  duration: number;
  peaks: number[];
  outdated: number;
}

const STATE_LABEL: Record<TakeState, { label: string; tone: "neutral" | "sage" | "amber" }> = {
  missing: { label: "No audio", tone: "neutral" },
  ready: { label: "Ready", tone: "sage" },
  "text-changed": { label: "Text changed", tone: "amber" },
  "voice-changed": { label: "Other voice", tone: "amber" },
};

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    });
  });

function Narration({ project }: { project: Project }) {
  const updateProject = useProjects((s) => s.update);
  const external = useMemo(() => normalizeNarration(project.narration), [project.narration]);
  const persist = useCallback((doc: NarrationDoc) => updateProject(project.id, { narration: doc }), [project.id, updateProject]);
  const { doc, update, flush, saveState } = useDocDraft(external, persist);

  const { available, loading: checking } = useVoiceAvailable();
  const { profiles, loaded: profilesLoaded, load: loadProfiles } = useVoices();
  const addGenerated = useAssets((s) => s.addGenerated);
  const player = useAudioPlayer();
  const browser = useBrowserSpeech();
  const pref = useBrowserVoicePref();

  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fatal, setFatal] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ ids: string[]; chars: number } | null>(null);
  const [mix, setMix] = useState<Mix | null>(null);
  const [joining, setJoining] = useState<{ label: string; done: number; total: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [sessionChars, setSessionChars] = useState(0);

  const docRef = useRef(doc);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);
  useEffect(() => {
    void loadProfiles();
    pref.hydrate();
  }, [loadProfiles]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving the page stops generation; finished sentences are already saved.
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => () => (mix ? URL.revokeObjectURL(mix.url) : undefined), [mix]);

  const profile = profiles.find((p) => p.id === doc.profileId) ?? null;
  const key = profile ? voiceKey(profile) : null;
  const stats = narrationStats(doc, key);
  const stamp = sourceUpdatedAt(project, doc.source);
  const stale = doc.segments.length > 0 && stamp !== null && doc.sourceUpdatedAt !== stamp;
  const board = useMemo(() => normalizeStoryboard(project.storyboard), [project.storyboard]);
  const hasScript = !!project.script?.text?.trim();
  const hasScenes = board.scenes.some((s) => s.narration.trim());
  const running = !!run;
  const canGenerate = available && !!profile && !running;

  /* ------------------------------- Segments ------------------------------- */

  const rebuild = (source: NarrationDoc["source"]) => {
    const next = buildSegments(project, source);
    if (!next.length) {
      toast(source === "storyboard" ? "The storyboard has no narration text yet." : "The script has no spoken text yet.", "error");
      return;
    }
    const { segments, dropped } = reconcile(docRef.current.segments, next);
    update((d) => ({ ...d, source, segments, sourceUpdatedAt: sourceUpdatedAt(project, source) }), { immediate: true });
    void takeRepo.remove(dropped);
    setMix(null);
    const kept = segments.filter((s) => s.take).length;
    toast(`${segments.length} sentence${segments.length === 1 ? "" : "s"}${kept ? `, kept audio for ${kept}` : ""}.`, "success");
  };

  const editText = (id: string, text: string) => update((d) => ({ ...d, segments: d.segments.map((s) => (s.id === id ? { ...s, text } : s)) }));

  const removeSegment = (id: string) => {
    const index = docRef.current.segments.findIndex((s) => s.id === id);
    const seg = docRef.current.segments[index];
    if (!seg) return;
    update((d) => ({ ...d, segments: d.segments.filter((s) => s.id !== id) }), { immediate: true });
    toast({
      title: "Sentence removed from the narration.",
      description: "The script is unchanged.",
      tone: "success",
      action: {
        label: "Undo",
        run: () =>
          update((d) => {
            const segments = [...d.segments];
            segments.splice(Math.min(index, segments.length), 0, seg);
            return { ...d, segments };
          }, { immediate: true }),
      },
    });
  };

  /* ------------------------------ Generation ------------------------------ */

  const generateOne = async (segId: string, signal: AbortSignal, seed: number) => {
    const p = profile!;
    const segments = docRef.current.segments;
    const index = segments.findIndex((s) => s.id === segId);
    if (index < 0) return 0;
    const seg = segments[index];
    const res = await speak({ provider: "elevenlabs", voiceId: p.voiceId, modelId: p.modelId, text: seg.text, settings: p.settings, ...neighbours(segments, index), seed }, signal);
    const buffer = await decodeAudio(res.blob);
    const take: NarrationTake = {
      id: newId("tk"),
      text: seg.text,
      voiceKey: voiceKey(p),
      mime: res.blob.type || "audio/mpeg",
      duration: buffer.duration,
      peaks: peaks(buffer, 48),
      characterCost: res.characterCost,
      createdAt: Date.now(),
    };
    await takeRepo.put({ id: take.id, projectId: project.id, blob: res.blob, createdAt: take.createdAt });
    const replaced: string[] = [];
    let found = false;
    update((d) => ({
      ...d,
      segments: d.segments.map((s) => {
        if (s.id !== segId) return s;
        found = true;
        if (s.take) replaced.push(s.take.id);
        return { ...s, take };
      }),
    }));
    // Removed while generating: drop the new audio. Otherwise free the previous take.
    void takeRepo.remove(found ? replaced : [take.id]);
    return res.characterCost ?? seg.text.length;
  };

  const generate = async (ids: string[]) => {
    if (!profile || !ids.length || abortRef.current) return;
    const ac = new AbortController();
    abortRef.current = ac;
    player.stop();
    setFatal(null);
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !ids.includes(k))));
    setRun({ done: 0, total: ids.length, failed: 0, chars: 0 });
    let next = 0;
    let failedCount = 0;

    const worker = async () => {
      while (!ac.signal.aborted && next < ids.length) {
        const id = ids[next++];
        setBusy((b) => [...b, id]);
        let failed = false;
        try {
          let attempt = 0;
          for (;;) {
            try {
              const used = await generateOne(id, ac.signal, Math.floor(Math.random() * 4_294_967_295));
              setSessionChars((c) => c + used);
              setRun((r) => r && { ...r, chars: r.chars + used });
              break;
            } catch (e) {
              // Rate limits are usually momentary: back off twice before giving up on this sentence.
              if (e instanceof VoiceClientError && e.code === "rate_limited" && attempt < 2 && !ac.signal.aborted) {
                await sleep(attempt === 0 ? 2500 : 6000, ac.signal);
                attempt++;
                continue;
              }
              throw e;
            }
          }
        } catch (e) {
          if (ac.signal.aborted) break;
          failed = true;
          const code = e instanceof VoiceClientError ? e.code : "provider_error";
          const message = e instanceof Error ? e.message : "Generation failed.";
          if (FATAL.has(code)) {
            setFatal(message);
            ac.abort();
          } else setErrors((m) => ({ ...m, [id]: message }));
        } finally {
          setBusy((b) => b.filter((x) => x !== id));
          if (failed) failedCount++;
          setRun((r) => r && { ...r, done: r.done + 1, failed: r.failed + (failed ? 1 : 0) });
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, worker));
    abortRef.current = null;
    await flush();
    setRun(null);
    if (ids.length > 1 && !ac.signal.aborted) {
      toast(failedCount ? `Generated ${ids.length - failedCount} of ${ids.length}; ${failedCount} failed.` : `Generated ${ids.length} sentences.`, failedCount ? "error" : "success");
    }
  };

  const requestGenerate = (ids: string[]) => {
    const chars = ids.reduce((a, id) => a + (doc.segments.find((s) => s.id === id)?.text.length ?? 0), 0);
    if (chars > CONFIRM_CHARS) setConfirm({ ids, chars });
    else void generate(ids);
  };

  const pendingIds = doc.segments.filter((s) => takeState(s, key) !== "ready").map((s) => s.id);

  /* -------------------------------- Export -------------------------------- */

  const exportRange = async (segments: NarrationSegment[], label: string) => {
    const missing = segments.filter((s) => !s.take).length;
    if (missing) {
      toast(`${missing} sentence${missing === 1 ? " has" : "s have"} no audio yet. Generate ${missing === 1 ? "it" : "them"} first.`, "error");
      return;
    }
    player.stop();
    setJoining({ label, done: 0, total: segments.length });
    try {
      const parts = [];
      for (const s of segments) {
        const blob = await takeRepo.getBlob(s.take!.id);
        if (!blob) throw new Error("Some audio is missing from this browser’s storage. Regenerate the sentences marked “No audio”.");
        parts.push({ blob, pauseAfter: PAUSES[doc.pause][s.breakAfter] });
      }
      const result = await joinTakes(parts, (done, total) => setJoining({ label, done, total }));
      setMix({ label, wav: result.wav, url: URL.createObjectURL(result.wav), duration: result.duration, peaks: result.peaks, outdated: segments.filter((s) => takeState(s, key) !== "ready").length });
    } catch (e) {
      // A take whose audio vanished (e.g. storage cleared) is marked missing so it can be regenerated.
      const ids = new Set<string>();
      for (const s of segments) if (s.take && !(await takeRepo.getBlob(s.take.id))) ids.add(s.id);
      if (ids.size) update((d) => ({ ...d, segments: d.segments.map((s) => (ids.has(s.id) ? { ...s, take: null } : s)) }), { immediate: true });
      toast(e instanceof Error ? e.message : "Could not join the audio.", "error");
    } finally {
      setJoining(null);
    }
  };

  const saveMix = async () => {
    if (!mix) return;
    setSaving(true);
    try {
      await addGenerated(mix.wav, { name: `${project.name} — ${mix.label}`, projectId: project.id, tags: ["narration"], waveform: mix.peaks, duration: mix.duration });
      toast({ title: "Saved to the Asset Library.", tone: "success", description: `${formatBytes(mix.wav.size)} WAV in this project.` });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save the audio.", "error");
    } finally {
      setSaving(false);
    }
  };

  /* --------------------------------- Views --------------------------------- */

  const groups = useMemo(() => {
    const out: { sceneId: string | null; segments: NarrationSegment[] }[] = [];
    for (const s of doc.segments) {
      const last = out[out.length - 1];
      if (last && last.sceneId === s.sceneId) last.segments.push(s);
      else out.push({ sceneId: s.sceneId, segments: [s] });
    }
    return out;
  }, [doc.segments]);

  const sceneTitle = (id: string | null) => {
    const i = board.scenes.findIndex((s) => s.id === id);
    return i < 0 ? "Scene (removed from storyboard)" : `Scene ${i + 1}${board.scenes[i].title ? ` · ${board.scenes[i].title}` : ""}`;
  };

  const readAll = () => {
    if (browser.speaking === "all") return browser.stop();
    player.stop();
    void browser.speakAll("all", doc.segments.map((s) => s.text), { voiceURI: pref.voiceURI, rate: pref.rate * (profile?.settings.speed ?? 1), pitch: pref.pitch });
  };

  return (
    <Page>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <BackToProject project={project} />
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] font-semibold tracking-tight text-ink-50">Narration</h1>
            <SaveIndicator state={saveState} />
          </div>
        </div>
        <VoiceStatus />
      </div>

      {!checking && !available && <VoiceSetupNotice className="mb-5" />}

      <Panel className="mb-5">
        <div className="flex flex-wrap items-end gap-4 p-4">
          <label className="flex min-w-[min(100%,16rem)] flex-1 flex-col gap-1.5 text-[12.5px] text-ink-300">
            Voice
            <Select value={doc.profileId ?? ""} onChange={(e) => update((d) => ({ ...d, profileId: e.target.value || null }), { immediate: true })} disabled={running}>
              <option value="">{profilesLoaded && profiles.length === 0 ? "No voice profiles yet" : "Choose a voice profile"}</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.voiceName}, {voiceModel(p.modelId).label}
                </option>
              ))}
              {doc.profileId && !profile && profilesLoaded && <option value={doc.profileId}>Deleted profile</option>}
            </Select>
          </label>
          <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-300">
            Read from
            <Select value={doc.source} onChange={(e) => rebuild(e.target.value as NarrationDoc["source"])} disabled={running} className="w-auto">
              <option value="script" disabled={!hasScript}>
                Script
              </option>
              <option value="storyboard" disabled={!hasScenes}>
                Storyboard scenes
              </option>
            </Select>
          </label>
          <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-300">
            Pauses
            <Select value={doc.pause} onChange={(e) => update((d) => ({ ...d, pause: e.target.value as PauseStyle }))} className="w-auto">
              {(Object.keys(PAUSE_LABELS) as PauseStyle[]).map((p) => (
                <option key={p} value={p}>
                  {PAUSE_LABELS[p]}
                </option>
              ))}
            </Select>
          </label>
          <ButtonLink href="/voice" variant="ghost" size="sm" className="mb-1">
            Manage voices
          </ButtonLink>
        </div>
        {profile && (
          <p className="border-t border-ink-800 px-4 py-2.5 text-[12px] text-ink-400">
            {profile.voiceName}
            {profile.voiceMeta ? ` · ${profile.voiceMeta}` : ""} · {voiceModel(profile.modelId).label} · stability {profile.settings.stability.toFixed(2)} · speed {profile.settings.speed.toFixed(2)}×
          </p>
        )}
      </Panel>

      {stale && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-[#4a3a17] bg-amber-900/50 px-4 py-3 text-[13px] text-amber-400">
          <AlertTriangle className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">The {doc.source === "storyboard" ? "storyboard" : "script"} changed after these sentences were made. Update them to match: audio for unchanged sentences is kept, and edits made only here are replaced by the current text.</span>
          <Button size="sm" variant="secondary" icon={<ListRestart className="size-3.5" />} onClick={() => rebuild(doc.source)} disabled={running}>
            Update sentences
          </Button>
        </div>
      )}

      {doc.segments.length === 0 ? (
        <EmptyState
          icon={<Volume2 className="size-5" />}
          title={hasScript || hasScenes ? "Split the narration into sentences" : "Write a script first"}
          description={
            hasScript || hasScenes
              ? "Narration is generated sentence by sentence, so you can redo any single line without paying for the whole script again."
              : "Narration is read from the project’s script or storyboard."
          }
          action={
            hasScript || hasScenes ? (
              <div className="flex flex-wrap justify-center gap-2">
                {hasScript && (
                  <Button variant="primary" onClick={() => rebuild("script")}>
                    From the script
                  </Button>
                )}
                {hasScenes && (
                  <Button variant={hasScript ? "secondary" : "primary"} onClick={() => rebuild("storyboard")}>
                    From storyboard scenes
                  </Button>
                )}
              </div>
            ) : (
              <ButtonLink href={`/script/${project.id}`} variant="primary">
                Open Script Studio
              </ButtonLink>
            )
          }
        />
      ) : (
        <>
          <Panel className="mb-5">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
              <dl className="flex flex-wrap gap-x-6 gap-y-2 text-[12.5px]">
                <div>
                  <dt className="text-ink-500">Sentences</dt>
                  <dd className="font-mono text-ink-100">{stats.total}</dd>
                </div>
                <div>
                  <dt className="text-ink-500">With audio</dt>
                  <dd className="font-mono text-ink-100">
                    {stats.ready}
                    {stats.outdated ? <span className="text-amber-400"> +{stats.outdated} outdated</span> : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-500">Runtime so far</dt>
                  <dd className="font-mono text-ink-100">{formatDuration(Math.round(stats.seconds))}</dd>
                </div>
                <div>
                  <dt className="text-ink-500">Still to generate</dt>
                  <dd className="font-mono text-ink-100">{stats.pendingChars.toLocaleString()} chars</dd>
                </div>
                {sessionChars > 0 && (
                  <div>
                    <dt className="text-ink-500">Used this session</dt>
                    <dd className="font-mono text-ink-100">{sessionChars.toLocaleString()} chars</dd>
                  </div>
                )}
              </dl>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {browser.supported && (
                  <Button size="sm" variant="ghost" icon={browser.speaking === "all" ? <Square className="size-3.5" /> : <Volume2 className="size-3.5" />} onClick={readAll} title="Free preview with your browser’s voice; not saved">
                    {browser.speaking === "all" ? "Stop reading" : "Read with browser voice"}
                  </Button>
                )}
                <Button size="sm" variant="secondary" icon={<FileAudio className="size-3.5" />} loading={!!joining && joining.label === "narration"} disabled={running || !!joining || stats.ready + stats.outdated === 0} onClick={() => void exportRange(doc.segments, "narration")}>
                  Join full narration
                </Button>
                {running ? (
                  <Button size="sm" variant="secondary" icon={<Square className="size-3.5" />} onClick={() => abortRef.current?.abort()}>
                    Stop
                  </Button>
                ) : (
                  <Button size="sm" variant="primary" icon={<Sparkles className="size-3.5" />} disabled={!canGenerate || pendingIds.length === 0} onClick={() => requestGenerate(pendingIds)} title={!profile ? "Choose a voice profile first" : undefined}>
                    {pendingIds.length ? `Generate ${pendingIds.length} sentence${pendingIds.length === 1 ? "" : "s"}` : "All sentences voiced"}
                  </Button>
                )}
              </div>
            </div>
            {available && !profile && profilesLoaded && (
              <p className="border-t border-ink-800 px-4 py-2.5 text-[12.5px] text-ink-300">
                Choose a voice above{profiles.length === 0 ? <> — first <Link href="/voice" className="text-ember-400 hover:underline">create a voice profile</Link></> : null}.
              </p>
            )}
            {run && (
              <div className="border-t border-ink-800 px-4 py-3" aria-live="polite">
                <div className="mb-1.5 flex justify-between text-[12px] text-ink-400">
                  <span>
                    Generating {run.done} of {run.total}
                    {run.failed ? ` · ${run.failed} failed` : ""}
                  </span>
                  <span className="font-mono">{run.chars.toLocaleString()} chars</span>
                </div>
                <Meter value={run.done} max={run.total} label="Generation progress" />
              </div>
            )}
            {joining && (
              <div className="border-t border-ink-800 px-4 py-3">
                <div className="mb-1.5 text-[12px] text-ink-400">
                  Joining audio {joining.done} of {joining.total}…
                </div>
                <Meter value={joining.done} max={joining.total} label="Joining progress" />
              </div>
            )}
            {fatal && (
              <div role="alert" className="flex flex-wrap items-center gap-2 border-t border-[#5a2224] bg-rose-900 px-4 py-2.5 text-[12.5px] text-rose-400">
                <AlertTriangle className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1">Stopped: {fatal}</span>
                <button type="button" onClick={() => setFatal(null)} aria-label="Dismiss" className="p-1 hover:text-rose-300">
                  <X className="size-3.5" />
                </button>
              </div>
            )}
          </Panel>

          {mix && <MixPanel mix={mix} saving={saving} onSave={() => void saveMix()} onClose={() => setMix(null)} projectName={project.name} />}

          <div className="space-y-5">
            {groups.map((g, gi) => (
              <Panel key={`${g.sceneId ?? "script"}-${gi}`}>
                {doc.source === "storyboard" && (
                  <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-4 py-2.5">
                    <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink-100">{sceneTitle(g.sceneId)}</h2>
                    <span className="font-mono text-[11.5px] text-ink-500">{formatDuration(Math.round(g.segments.reduce((a, s) => a + (s.take?.duration ?? 0), 0)))}</span>
                    <Button size="sm" variant="ghost" icon={<FileAudio className="size-3.5" />} disabled={running || !!joining} onClick={() => void exportRange(g.segments, sceneTitle(g.sceneId))}>
                      Join scene
                    </Button>
                  </div>
                )}
                <ol>
                  {g.segments.map((s) => {
                    const index = doc.segments.indexOf(s);
                    return (
                      <Fragment key={s.id}>
                        <SegmentRow
                          index={index}
                          segment={s}
                          state={takeState(s, key)}
                          busy={busy.includes(s.id)}
                          error={errors[s.id]}
                          playing={player.current === s.id}
                          progress={player.current === s.id ? player.progress : 0}
                          reading={browser.speaking === s.id}
                          canGenerate={canGenerate}
                          onText={(t) => editText(s.id, t)}
                          onPlay={() => void player.play(s.id, async () => (s.take ? ((await takeRepo.getBlob(s.take.id)) ?? null) : null))}
                          onSeek={player.seek}
                          onGenerate={() => void generate([s.id])}
                          onRead={() => (browser.speaking === s.id ? browser.stop() : void browser.speakAll(s.id, [s.text], { voiceURI: pref.voiceURI, rate: pref.rate * (profile?.settings.speed ?? 1), pitch: pref.pitch }))}
                          onRemove={() => removeSegment(s.id)}
                          browserSupported={browser.supported}
                        />
                        {s.breakAfter === "paragraph" && doc.source === "script" && index < doc.segments.length - 1 && <li aria-hidden className="h-2 border-b border-ink-800 bg-ink-950/40" />}
                      </Fragment>
                    );
                  })}
                </ol>
              </Panel>
            ))}
          </div>
          {player.error && <p className="mt-3 text-[12.5px] text-rose-400">{player.error}</p>}
          <p className="mt-4 text-[12px] text-ink-500">
            Editing a sentence here changes only the narration, not the script (until you update the sentences from it). Audio is stored in this browser; joined narration is saved as a WAV file ({formatBytes(Math.round(stats.seconds * 88_200))} at the current length).
          </p>
        </>
      )}

      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        size="sm"
        title={`Generate ${confirm?.ids.length} sentences?`}
        description={`This uses about ${confirm?.chars.toLocaleString()} characters of your ElevenLabs allowance. You can stop at any time; finished sentences are kept.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                const ids = confirm?.ids ?? [];
                setConfirm(null);
                void generate(ids);
              }}
            >
              Generate
            </Button>
          </>
        }
      />
    </Page>
  );
}

function SegmentRow(props: {
  index: number;
  segment: NarrationSegment;
  state: TakeState;
  busy: boolean;
  error?: string;
  playing: boolean;
  progress: number;
  reading: boolean;
  canGenerate: boolean;
  browserSupported: boolean;
  onText: (t: string) => void;
  onPlay: () => void;
  onSeek: (f: number) => void;
  onGenerate: () => void;
  onRead: () => void;
  onRemove: () => void;
}) {
  const { index, segment: s, state, busy, error, playing, progress } = props;
  const st = STATE_LABEL[state];
  return (
    <li className={cx("grid gap-3 border-b border-ink-800 px-4 py-3 last:border-0 md:grid-cols-[2rem_1fr_15rem]", busy && "bg-ember-500/5")}>
      <span className="hidden pt-2 font-mono text-[11px] text-ink-500 md:block">{index + 1}</span>
      <div className="min-w-0">
        <Textarea aria-label={`Sentence ${index + 1}`} rows={Math.min(5, Math.max(1, Math.ceil(s.text.length / 90)))} value={s.text} onChange={(e) => props.onText(e.target.value)} className="min-h-0! resize-y py-1.5 text-[13.5px] leading-relaxed" />
        {error && (
          <p role="alert" className="mt-1 text-[12px] text-rose-400">
            {error}
          </p>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <Badge tone={st.tone}>{busy ? "Generating…" : st.label}</Badge>
          {s.take && <span className="font-mono text-[11px] text-ink-500">{s.take.duration.toFixed(1)}s</span>}
          <span className="ml-auto font-mono text-[10.5px] text-ink-600">{s.text.length} ch</span>
        </div>
        {s.take ? <Waveform peaks={s.take.peaks} progress={progress} onSeek={playing ? props.onSeek : undefined} className="h-7" label={`Sentence ${index + 1} audio`} /> : <div className="h-7 rounded bg-ink-850" />}
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" disabled={!s.take} onClick={props.onPlay} aria-label={playing ? "Pause" : `Play sentence ${index + 1}`} className="flex size-7 items-center justify-center rounded-md text-ink-200 hover:bg-ink-800 disabled:opacity-30">
            {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          </button>
          <Button size="sm" variant="ghost" icon={s.take ? <RotateCcw className="size-3.5" /> : <Sparkles className="size-3.5" />} loading={busy} disabled={!props.canGenerate || busy || !s.text.trim()} onClick={props.onGenerate} className="h-7 px-2">
            {s.take ? "Redo" : "Generate"}
          </Button>
          {props.browserSupported && (
            <button type="button" onClick={props.onRead} title="Read with the free browser voice (not saved)" aria-label={props.reading ? "Stop reading" : `Read sentence ${index + 1} with browser voice`} className="flex size-7 items-center justify-center rounded-md text-ink-400 hover:bg-ink-800 hover:text-ink-100">
              {props.reading ? <Square className="size-3.5" /> : <Volume2 className="size-3.5" />}
            </button>
          )}
          <button type="button" onClick={props.onRemove} disabled={busy} aria-label={`Remove sentence ${index + 1} from narration`} className="ml-auto flex size-7 items-center justify-center rounded-md text-ink-500 hover:bg-ink-800 hover:text-rose-400 disabled:opacity-30">
            <Trash2 className="size-3.5" />
          </button>
        </div>
      </div>
    </li>
  );
}

function MixPanel({ mix, saving, onSave, onClose, projectName }: { mix: Mix; saving: boolean; onSave: () => void; onClose: () => void; projectName: string }) {
  const player = useAudioPlayer();
  const playing = player.current === "mix";
  return (
    <Panel className="mb-5 border-ember-900">
      <div className="flex flex-wrap items-center gap-3 px-4 pt-4">
        <button type="button" onClick={() => void player.play("mix", async () => mix.url)} aria-label={playing ? "Pause" : "Play joined narration"} className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ember-500 text-ink-950 hover:bg-ember-400">
          {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-medium capitalize text-ink-50">{mix.label}</p>
          <p className="text-[12px] text-ink-400">
            {formatDuration(Math.round(mix.duration))} · WAV · {formatBytes(mix.wav.size)}
          </p>
        </div>
        <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} onClick={() => downloadBlob(mix.wav, `${safeFilename(`${projectName} ${mix.label}`)}.wav`)}>
          Download
        </Button>
        <Button size="sm" variant="primary" loading={saving} onClick={onSave}>
          Save to Asset Library
        </Button>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-ink-500 hover:bg-ink-800 hover:text-ink-100">
          <X className="size-4" />
        </button>
      </div>
      <Waveform peaks={mix.peaks} progress={playing ? player.progress : 0} onSeek={playing ? player.seek : undefined} className="mx-4 my-3 h-14" label="Joined narration" />
      {mix.outdated > 0 && <p className="px-4 pb-3 text-[12px] text-amber-400">{mix.outdated} sentence{mix.outdated === 1 ? " uses" : "s use"} audio from an older text or another voice.</p>}
      {player.error && <p className="px-4 pb-3 text-[12px] text-rose-400">{player.error}</p>}
    </Panel>
  );
}
