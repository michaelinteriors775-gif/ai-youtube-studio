"use client";

import { AlertTriangle, Film, Pause, Play, Plus, Scale, Upload } from "lucide-react";
import Link from "next/link";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { LicenseFields } from "@/components/assets/LicenseFields";
import { BackToProject, ProjectScoped } from "@/components/projects/ProjectScoped";
import { Badge, Button, ButtonLink, EmptyState, Page, Panel, PanelHeader } from "@/components/ui";
import { Waveform } from "@/components/ui/media";
import { moodFromText, sfxFromText, MOODS, SFX_PRESETS } from "@/lib/audio/procedural";
import { placeSound, type SoundRole } from "@/lib/audio/placement";
import { assetRepo } from "@/lib/db";
import { normalizeStoryboard } from "@/lib/docs";
import { normalizeTimeline, timelineDuration } from "@/lib/editor/model";
import { cx, formatDuration } from "@/lib/format";
import { licenseInfo, sceneStartsInEdit } from "@/lib/seo/model";
import type { Asset, Project } from "@/lib/types";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { BedGenerator, ElevenMusic, ElevenSfx, SfxGenerator, type GenPreset, type GenTab } from "./Generators";

export function SoundStudio({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectScoped id={id} backHref="/audio" backLabel="Choose another project">
      {(project) => <SoundShell key={project.id} project={project} />}
    </ProjectScoped>
  );
}

const TABS: { id: GenTab; label: string; note: string }[] = [
  { id: "bed", label: "Music bed", note: "Free" },
  { id: "sfx", label: "Sound effect", note: "Free" },
  { id: "el-sfx", label: "AI sound effect", note: "ElevenLabs" },
  { id: "el-music", label: "AI music", note: "ElevenLabs, paid plans" },
];

/** Roughly whether an asset is music (vs a short effect), for where it goes in the edit. */
const roleOf = (a: Asset): SoundRole => (a.tags.includes("sfx") ? "sfx" : a.tags.includes("music") ? "music" : (a.duration ?? 0) >= 20 ? "music" : "sfx");

function SoundShell({ project }: { project: Project }) {
  const assets = useAssets((s) => s.assets);
  const loaded = useAssets((s) => s.loaded);
  const [tab, setTab] = useState<GenTab>("bed");
  const [preset, setPreset] = useState<GenPreset | null>(null);
  const [scope, setScope] = useState<"project" | "all">("project");
  const [openLicense, setOpenLicense] = useState<string | null>(null);
  /** Scene a freshly saved sound was made for, so "Add to edit" can offer its start. */
  const [madeFor, setMadeFor] = useState<Record<string, string>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const genRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!useAssets.getState().loaded) void useAssets.getState().load();
  }, []);

  const timeline = useMemo(() => normalizeTimeline(project.timeline), [project.timeline]);
  const editLength = timeline ? timelineDuration(timeline) : 0;
  const scenes = useMemo(() => normalizeStoryboard(project.storyboard).scenes, [project.storyboard]);
  const starts = useMemo(() => sceneStartsInEdit(timeline, scenes), [timeline, scenes]);
  const ideas = scenes.map((s, i) => ({ scene: s, index: i, mood: s.music.trim() ? moodFromText(s.music) : null, effects: sfxFromText(s.sfx) })).filter((x) => x.scene.music.trim() || x.scene.sfx.trim());

  const audio = assets.filter((a) => a.kind === "audio" && (scope === "all" || a.projectId === project.id)).sort((a, b) => b.createdAt - a.createdAt);
  const usedIds = useMemo(() => new Set((timeline?.clips ?? []).flatMap((c) => (c.type === "audio" && c.source.kind === "asset" ? [c.source.id] : []))), [timeline]);
  const usedProblems = assets.filter((a) => usedIds.has(a.id) && (licenseInfo(a.license?.kind).monetizable === false || !a.license || a.license.kind === "unknown"));

  const choose = (p: Omit<GenPreset, "nonce">) => {
    setTab(p.tab);
    setPreset((prev) => ({ ...p, nonce: (prev?.nonce ?? 0) + 1 }));
    genRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const addToEdit = async (a: Asset, at: number, role: SoundRole) => {
    const fresh = useProjects.getState().projects.find((p) => p.id === project.id);
    const doc = normalizeTimeline(fresh?.timeline);
    if (!doc) return toast("Assemble an edit in the Video Editor first.", "error");
    try {
      const r = placeSound(doc, a, role, at);
      await useProjects.getState().update(project.id, { timeline: r.doc });
      toast({ tone: "success", title: `Added to the edit at ${formatDuration(at)}`, description: `On the “${r.trackName}” track${role === "music" ? ", at 30% volume with fades" : ""}. Adjust it in the Video Editor.` });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't add it to the edit.", "error");
    }
  };

  const onSaved = (a: Asset, sceneId: string | null) => {
    if (sceneId) setMadeFor((m) => ({ ...m, [a.id]: sceneId }));
  };

  const importAudio = async (files: File[]) => {
    const audioFiles = files.filter((f) => f.type.startsWith("audio/"));
    if (!audioFiles.length) return toast("Choose audio files (MP3, WAV, M4A, OGG…).", "error");
    const added = await useAssets.getState().importFiles(audioFiles, project.id);
    if (added.length) {
      setScope("project");
      setOpenLicense(added[0].id);
      toast({ tone: "neutral", title: `Imported ${added.length} file${added.length === 1 ? "" : "s"}`, description: "Set where each one came from and its licence, so credits and warnings are right." });
    }
  };

  return (
    <Page>
      <div className="mb-5">
        <BackToProject project={project} />
        <h1 className="mt-1.5 text-[26px] font-semibold tracking-tight text-ink-50">Music &amp; Sound</h1>
        <p className="mt-1 text-[13px] text-ink-400">
          {timeline ? (
            <>
              The edit is {formatDuration(editLength)} long and has {[...usedIds].length} music or sound file{usedIds.size === 1 ? "" : "s"} in it.{" "}
              <Link href={`/editor/${project.id}`} className="text-ember-400 hover:underline">
                Open the Video Editor
              </Link>
            </>
          ) : (
            <>
              There&rsquo;s no edit yet; you can make and collect sounds now and add them once you&rsquo;ve{" "}
              <Link href={`/editor/${project.id}`} className="text-ember-400 hover:underline">
                assembled the edit
              </Link>
              .
            </>
          )}
        </p>
      </div>

      {usedProblems.length > 0 && (
        <div className="mb-5 flex gap-3 rounded-xl border border-rose-400/30 bg-rose-900/40 p-3 text-[12.5px] text-ink-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-400" />
          <div>
            <p className="font-medium text-rose-400">Check these before publishing</p>
            <ul className="mt-1 space-y-0.5">
              {usedProblems.map((a) => (
                <li key={a.id}>
                  “{a.name}”: {licenseInfo(a.license?.kind).monetizable === false ? "non-commercial licence — not allowed in a monetised video." : "licence unknown."}{" "}
                  <button type="button" className="text-ember-400 hover:underline" onClick={() => setOpenLicense(a.id)}>
                    Set licence
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {ideas.length > 0 && (
        <Panel className="mb-5">
          <PanelHeader title="Ideas from your storyboard" description="Matched from the words in each scene's music and sound notes. Click one to set up a generator." />
          <ul className="divide-y divide-ink-800">
            {ideas.map(({ scene, index, mood, effects }) => (
              <li key={scene.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1 text-[12.5px]">
                  <p className="font-medium text-ink-100">
                    {index + 1}. {scene.title || "Untitled scene"}
                    {starts.has(scene.id) && <span className="ml-2 font-mono text-[11px] text-ink-500">{formatDuration(starts.get(scene.id))}</span>}
                  </p>
                  {scene.music.trim() && <p className="text-ink-400">Music: {scene.music}</p>}
                  {scene.sfx.trim() && <p className="text-ink-400">Sound: {scene.sfx}</p>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {mood && (
                    <Button size="sm" variant="secondary" onClick={() => choose({ tab: "bed", mood, sceneId: scene.id })}>
                      {MOODS.find((m) => m.id === mood)!.label} bed
                    </Button>
                  )}
                  {effects.map((e) => (
                    <Button key={e} size="sm" variant="secondary" onClick={() => choose({ tab: "sfx", sfx: e, sceneId: scene.id })}>
                      {SFX_PRESETS.find((p) => p.id === e)!.label}
                    </Button>
                  ))}
                  {scene.sfx.trim() && (
                    <Button size="sm" variant="ghost" onClick={() => choose({ tab: "el-sfx", text: scene.sfx, sceneId: scene.id })}>
                      AI effect
                    </Button>
                  )}
                  {scene.music.trim() && (
                    <Button size="sm" variant="ghost" onClick={() => choose({ tab: "el-music", text: scene.music, sceneId: scene.id })}>
                      AI music
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div ref={genRef} className="scroll-mt-4">
          <Panel>
            <div role="tablist" aria-label="Generators" className="flex gap-1 overflow-x-auto border-b border-ink-800 px-2">
              {TABS.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={cx("-mb-px shrink-0 border-b-2 px-3 py-2.5 text-left", tab === t.id ? "border-ember-500" : "border-transparent")}>
                  <span className={cx("block text-[13px] font-medium", tab === t.id ? "text-ink-50" : "text-ink-300")}>{t.label}</span>
                  <span className="block text-[11px] text-ink-500">{t.note}</span>
                </button>
              ))}
            </div>
            <div className="p-4" role="tabpanel">
              {tab === "bed" && <BedGenerator projectId={project.id} preset={preset} editLength={editLength} onSaved={onSaved} />}
              {tab === "sfx" && <SfxGenerator projectId={project.id} preset={preset} onSaved={onSaved} />}
              {tab === "el-sfx" && <ElevenSfx projectId={project.id} preset={preset} onSaved={onSaved} />}
              {tab === "el-music" && <ElevenMusic projectId={project.id} preset={preset} editLength={editLength} onSaved={onSaved} />}
            </div>
          </Panel>
          <p className="mt-3 text-[12px] leading-relaxed text-ink-500">
            Only use audio you have the right to use. Imported music from the web needs a licence that allows YouTube use (and monetisation, if the channel is monetised); set it on each file so credits go into the description.
          </p>
        </div>

        <Panel>
          <PanelHeader
            title="Audio library"
            description="Music and sound for this video."
            actions={
              <>
                <input ref={fileInput} type="file" accept="audio/*" multiple hidden onChange={(e) => void importAudio(Array.from(e.target.files ?? [])).finally(() => (e.target.value = ""))} />
                <Button size="sm" variant="secondary" icon={<Upload className="size-3.5" />} onClick={() => fileInput.current?.click()}>
                  Import audio
                </Button>
              </>
            }
          />
          <div className="flex gap-1 px-4 pt-3" role="group" aria-label="Show">
            {(
              [
                ["project", "This project"],
                ["all", "Whole library"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={scope === id} onClick={() => setScope(id)} className={cx("rounded-md px-2.5 py-1 text-[12.5px]", scope === id ? "bg-ink-800 text-ink-50" : "text-ink-400 hover:text-ink-200")}>
                {label}
              </button>
            ))}
          </div>
          {!loaded ? (
            <div className="p-4 text-[12.5px] text-ink-500">Loading…</div>
          ) : audio.length === 0 ? (
            <EmptyState className="m-4" title="No music or sound yet" description="Make a music bed or sound effect, or import audio you're licensed to use." />
          ) : (
            <AudioList
              items={audio}
              usedIds={usedIds}
              openLicense={openLicense}
              setOpenLicense={setOpenLicense}
              canAdd={!!timeline}
              starts={starts}
              madeFor={madeFor}
              scenes={scenes.map((s, i) => ({ id: s.id, label: `${i + 1}. ${s.title || "Untitled scene"}` }))}
              onAdd={(a, at, role) => void addToEdit(a, at, role)}
            />
          )}
        </Panel>
      </div>
    </Page>
  );
}

/* ---------------------------------- Library ---------------------------------- */

function usePlayer() {
  const el = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = () => {
    el.current?.pause();
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    setPlaying(null);
  };
  useEffect(() => stop, []);
  const toggle = async (id: string) => {
    if (playing === id) return stop();
    stop();
    const blob = await assetRepo.getBlob(id);
    if (!blob) return toast("This file is no longer in browser storage.", "error");
    url.current = URL.createObjectURL(blob);
    el.current ??= new Audio();
    el.current.src = url.current;
    el.current.onended = stop;
    setPlaying(id);
    el.current.play().catch(() => {
      stop();
      toast("This browser couldn't play the file.", "error");
    });
  };
  return { playing, toggle };
}

function AudioList({
  items,
  usedIds,
  openLicense,
  setOpenLicense,
  canAdd,
  starts,
  madeFor,
  scenes,
  onAdd,
}: {
  items: Asset[];
  usedIds: Set<string>;
  openLicense: string | null;
  setOpenLicense: (id: string | null) => void;
  canAdd: boolean;
  starts: Map<string, number>;
  madeFor: Record<string, string>;
  scenes: { id: string; label: string }[];
  onAdd: (a: Asset, at: number, role: SoundRole) => void;
}) {
  const { playing, toggle } = usePlayer();
  const [placing, setPlacing] = useState<string | null>(null);
  return (
    <ul className="divide-y divide-ink-800">
      {items.map((a) => {
        const info = licenseInfo(a.license?.kind);
        const warn = !a.license || a.license.kind === "unknown" || info.monetizable === false;
        const role = roleOf(a);
        return (
          <li key={a.id} className="px-4 py-3">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => void toggle(a.id)} aria-label={playing === a.id ? `Stop ${a.name}` : `Play ${a.name}`} className="grid size-9 shrink-0 place-items-center rounded-full border border-ink-700 text-ink-200 hover:border-ember-500 hover:text-ink-50">
                {playing === a.id ? <Pause className="size-4" /> : <Play className="size-4" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-ink-100">{a.name}</p>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-500">
                  <span className="font-mono">{formatDuration(a.duration)}</span>
                  <Badge tone={warn ? (info.monetizable === false ? "rose" : "amber") : "neutral"}>{a.license ? info.label : "Licence not set"}</Badge>
                  {usedIds.has(a.id) && <Badge tone="sage">In the edit</Badge>}
                </div>
              </div>
              {a.waveform && a.waveform.length > 0 && <Waveform peaks={a.waveform} className="hidden h-8 w-24 sm:block" />}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 pl-12">
              <Button size="sm" variant="ghost" icon={<Scale className="size-3.5" />} onClick={() => setOpenLicense(openLicense === a.id ? null : a.id)} aria-expanded={openLicense === a.id}>
                Licence
              </Button>
              {canAdd ? (
                <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setPlacing(placing === a.id ? null : a.id)} aria-expanded={placing === a.id}>
                  Add to edit
                </Button>
              ) : (
                <ButtonLink size="sm" variant="ghost" icon={<Film className="size-3.5" />} href="/editor">
                  Make an edit first
                </ButtonLink>
              )}
            </div>
            {placing === a.id && (
              <PlaceMenu
                role={role}
                suggestedScene={madeFor[a.id] ?? null}
                starts={starts}
                scenes={scenes}
                onPlace={(at, r) => {
                  setPlacing(null);
                  onAdd(a, at, r);
                }}
              />
            )}
            {openLicense === a.id && (
              <div className="mt-3 rounded-lg border border-ink-800 bg-ink-900/60 p-3">
                <LicenseFields asset={a} compact />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function PlaceMenu({ role, suggestedScene, starts, scenes, onPlace }: { role: SoundRole; suggestedScene: string | null; starts: Map<string, number>; scenes: { id: string; label: string }[]; onPlace: (at: number, role: SoundRole) => void }) {
  const placed = scenes.filter((s) => starts.has(s.id));
  const [r, setR] = useState<SoundRole>(role);
  const [scene, setScene] = useState<string>(suggestedScene && starts.has(suggestedScene) ? suggestedScene : "");
  return (
    <div className="mt-2 ml-12 flex flex-wrap items-end gap-2 rounded-lg border border-ink-800 bg-ink-900/60 p-3 text-[12.5px]">
      <label className="text-ink-300">
        As
        <select value={r} onChange={(e) => setR(e.target.value as SoundRole)} className="ml-2 h-8 rounded-md border border-ink-700 bg-ink-850 px-2 text-ink-100">
          <option value="music">Music (low, faded)</option>
          <option value="sfx">Sound effect</option>
        </select>
      </label>
      <label className="text-ink-300">
        Starting at
        <select value={scene} onChange={(e) => setScene(e.target.value)} className="ml-2 h-8 max-w-[14rem] rounded-md border border-ink-700 bg-ink-850 px-2 text-ink-100">
          <option value="">The beginning (0:00)</option>
          {placed.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label} ({formatDuration(starts.get(s.id))})
            </option>
          ))}
        </select>
      </label>
      <Button size="sm" variant="primary" onClick={() => onPlace(scene ? (starts.get(scene) ?? 0) : 0, r)}>
        Add
      </Button>
    </div>
  );
}
