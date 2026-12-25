"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Clapperboard, Film, ImageIcon, LayoutPanelTop, Lightbulb, Sparkles, X } from "lucide-react";
import { use, useEffect, useMemo, useState } from "react";
import { AssetImage, ImagePickerDialog } from "@/components/images/shared";
import { BackToProject, ProjectScoped } from "@/components/projects/ProjectScoped";
import { Badge, Button, ButtonLink, Dialog, EmptyState, Page, Panel } from "@/components/ui";
import { normalizeStoryboard } from "@/lib/docs";
import { cx } from "@/lib/format";
import type { Project, Scene, VideoJob } from "@/lib/types";
import { useClientDate } from "@/lib/useClientDate";
import { MOTION_MOVES, type MotionMove } from "@/lib/video/motion";
import { estimateCost, VIDEO_ASPECTS, VIDEO_PROVIDER_IDS, videoModel, type VideoAspect, type VideoModel, type VideoProviderId } from "@/lib/video/protocol";
import { nearestDuration, suggestClip, type ClipSuggestion } from "@/lib/video/recommend";
import { useVideoProviders } from "@/lib/video/useVideoProviders";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { useVideoJobs, type NewVideoJob } from "@/stores/videoJobs";
import { aiSettings, ClipForm, effectiveVideoModel, MOTION_DURATIONS, type ClipDraft } from "./ClipForm";
import { ClipList } from "./Clips";
import { AssetVideo, useCanRenderMotion, usd, VideoSetupNotice, VideoStatus } from "./shared";

export function AnimationStudio({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectScoped id={id} backHref="/animation" backLabel="Choose another project">
      {(project) => <Studio key={project.id} project={project} />}
    </ProjectScoped>
  );
}

/* ------------------------------ Remembered settings ------------------------------ */

const PREFS_KEY = "kiln.videoPrefs";
type Prefs = Pick<ClipDraft, "provider" | "model" | "motionResolution" | "intensity" | "audio">;

function readPrefs(): Partial<Prefs> {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Record<string, unknown>;
    const out: Partial<Prefs> = {};
    if ((VIDEO_PROVIDER_IDS as readonly string[]).includes(raw.provider as string)) out.provider = raw.provider as VideoProviderId;
    if (typeof raw.model === "string" && videoModel(raw.model)) out.model = raw.model;
    if (raw.motionResolution === "720p" || raw.motionResolution === "1080p") out.motionResolution = raw.motionResolution;
    if (typeof raw.intensity === "number" && raw.intensity >= 0.05 && raw.intensity <= 0.35) out.intensity = raw.intensity;
    if (typeof raw.audio === "boolean") out.audio = raw.audio;
    return out;
  } catch {
    return {};
  }
}

function writePrefs(d: ClipDraft) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ provider: d.provider, model: d.model, motionResolution: d.motionResolution, intensity: d.intensity, audio: d.audio }));
  } catch {
    /* optional */
  }
}

const motionLabel = (m: MotionMove) => MOTION_MOVES.find((x) => x.id === m)?.label ?? m;

/* ----------------------------------- Studio ----------------------------------- */

type Tab = "scenes" | "clips";

function Studio({ project }: { project: Project }) {
  const search = useSearchParams();
  const { configured, loading: checking } = useVideoProviders();
  const canRender = useCanRenderMotion();
  const { jobs: allJobs, load, run } = useVideoJobs();
  const updateProject = useProjects((s) => s.update);
  const now = useClientDate();

  const board = useMemo(() => normalizeStoryboard(project.storyboard), [project.storyboard]);
  const sceneLabel = (s: Scene) => `Scene ${board.scenes.indexOf(s) + 1}${s.title ? ` · ${s.title}` : ""}`;
  const projectAspect: VideoAspect = (VIDEO_ASPECTS as readonly string[]).includes(project.exportSettings.aspect) ? (project.exportSettings.aspect as VideoAspect) : "16:9";

  const draftForScene = (scene: Scene, base: ClipDraft, preferAi: boolean): ClipDraft => {
    const sug = suggestClip(scene);
    return {
      ...base,
      sceneId: scene.id,
      imageAssetId: scene.imageAssetId,
      method: sug.kind === "ai" && preferAi ? "ai" : "motion",
      move: sug.move,
      motionDuration: nearestDuration(MOTION_DURATIONS, scene.durationSec),
      aiDuration: scene.durationSec,
      prompt: (scene.animationPrompt || scene.visual || scene.narration).trim(),
    };
  };

  const [draft, setDraft] = useState<ClipDraft>(() => {
    const prefs = readPrefs();
    const base: ClipDraft = {
      method: "motion",
      sceneId: null,
      imageAssetId: null,
      aspect: projectAspect,
      move: "zoom-in",
      intensity: prefs.intensity ?? 0.15,
      motionDuration: 5,
      motionResolution: prefs.motionResolution ?? "1080p",
      provider: prefs.provider ?? null,
      model: prefs.model ?? "",
      prompt: "",
      negative: "",
      aiDuration: 5,
      aiResolution: "",
      audio: prefs.audio ?? false,
      seed: "",
    };
    const scene = board.scenes.find((s) => s.id === search.get("scene"));
    return scene ? draftForScene(scene, base, false) : base;
  });
  const [tab, setTab] = useState<Tab>(board.scenes.length ? "scenes" : "clips");
  const [batch, setBatch] = useState<Scene[] | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  const model = effectiveVideoModel(draft, configured);
  const jobs = useMemo(() => allJobs.filter((j) => j.projectId === project.id), [allJobs, project.id]);
  const running = jobs.filter((j) => j.status === "running").length;
  const runningScenes = new Set(jobs.filter((j) => j.status === "running" && j.sceneId).map((j) => j.sceneId));

  const change = (patch: Partial<ClipDraft>) => {
    setDraft((d) => {
      const next = { ...d, ...patch };
      if ("provider" in patch || "model" in patch || "motionResolution" in patch || "intensity" in patch || "audio" in patch) writePrefs(next);
      return next;
    });
  };

  /* ---------------------------- Project updates ---------------------------- */

  const setSceneClip = (sceneId: string, assetId: string | null) => {
    const latest = useProjects.getState().projects.find((p) => p.id === project.id) ?? project;
    const b = normalizeStoryboard(latest.storyboard);
    return updateProject(project.id, { storyboard: { ...b, scenes: b.scenes.map((s) => (s.id === sceneId ? { ...s, videoAssetId: assetId } : s)), updatedAt: Date.now() } });
  };

  /** A scene's first finished clip becomes its clip if it has none yet. */
  const assignToScene = (job: VideoJob) => {
    if (!job.sceneId || !job.assetId) return;
    const latest = useProjects.getState().projects.find((p) => p.id === project.id);
    const scene = normalizeStoryboard(latest?.storyboard).scenes.find((s) => s.id === job.sceneId);
    if (scene && !scene.videoAssetId) void setSceneClip(scene.id, job.assetId);
  };

  /* -------------------------------- Running -------------------------------- */

  const start = (params: NewVideoJob) => {
    void run(params, assignToScene).catch((e) => toast(e instanceof Error ? e.message : "Could not start.", "error"));
  };

  const motionParams = (d: { sceneId: string | null; imageAssetId: string | null; move: MotionMove; duration: number }): NewVideoJob => ({
    projectId: project.id,
    sceneId: d.sceneId,
    provider: "local",
    model: d.move,
    prompt: "",
    negative: "",
    imageAssetId: d.imageAssetId,
    duration: d.duration,
    resolution: draft.motionResolution,
    aspect: draft.aspect,
    audio: false,
    seed: null,
    intensity: draft.intensity,
  });

  const aiParams = (m: VideoModel, d: ClipDraft): NewVideoJob => {
    const s = aiSettings(d, m);
    return {
      projectId: project.id,
      sceneId: d.sceneId,
      provider: m.provider,
      model: m.id,
      prompt: d.prompt.trim(),
      negative: m.negative ? d.negative.trim() : "",
      imageAssetId: d.imageAssetId,
      duration: s.duration,
      resolution: s.resolution,
      aspect: s.aspect,
      audio: m.audio && d.audio,
      seed: m.seed && d.seed ? Number(d.seed) : null,
      intensity: null,
    };
  };

  const submit = () => {
    if (draft.method === "motion") start(motionParams({ sceneId: draft.sceneId, imageAssetId: draft.imageAssetId, move: draft.move, duration: draft.motionDuration }));
    else if (model) start(aiParams(model, draft));
    setTab("clips");
  };

  const retry = (job: VideoJob) => {
    if (job.provider !== "local" && !configured.includes(job.provider)) return toast("That provider is no longer configured on the server.", "error");
    const { id: _id, status: _s, remote: _r, assetId: _a, error: _e, createdAt: _c, updatedAt: _u, estimate: _est, ...params } = job;
    start(params);
    setTab("clips");
  };

  const reuse = (job: VideoJob) => {
    if (job.provider === "local") {
      change({ method: "motion", sceneId: job.sceneId, imageAssetId: job.imageAssetId, move: job.model as MotionMove, motionDuration: job.duration, motionResolution: job.resolution === "720p" ? "720p" : "1080p", aspect: job.aspect ?? draft.aspect, intensity: job.intensity ?? draft.intensity });
    } else {
      change({ method: "ai", sceneId: job.sceneId, imageAssetId: job.imageAssetId, provider: job.provider, model: job.model, prompt: job.prompt, negative: job.negative, aiDuration: job.duration, aiResolution: job.resolution, aspect: job.aspect ?? draft.aspect, audio: job.audio, seed: job.seed === null ? "" : String(job.seed) });
    }
    toast("Settings loaded into the form.", "success");
  };

  const pickScene = (sceneId: string | null) => {
    const scene = sceneId ? board.scenes.find((s) => s.id === sceneId) : undefined;
    if (!scene) return change({ sceneId: null });
    setDraft((d) => draftForScene(scene, d, d.method === "ai" && !!model));
  };

  const quickMotion = (scene: Scene) => {
    if (!scene.imageAssetId) return;
    start(motionParams({ sceneId: scene.id, imageAssetId: scene.imageAssetId, move: suggestClip(scene).move, duration: nearestDuration(MOTION_DURATIONS, scene.durationSec) }));
  };

  const runBatch = (scenes: Scene[], useAi: boolean) => {
    let motion = 0;
    let aiCount = 0;
    for (const scene of scenes) {
      const sug = suggestClip(scene);
      if (useAi && model && sug.kind === "ai") {
        const d = draftForScene(scene, draft, true);
        start(aiParams(model, d));
        aiCount++;
      } else {
        quickMotion(scene);
        motion++;
      }
    }
    toast(`Started ${motion} pan & zoom clip${motion === 1 ? "" : "s"}${aiCount ? ` and ${aiCount} AI clip${aiCount === 1 ? "" : "s"}` : ""}.`, "success");
    setTab("clips");
  };

  const pending = board.scenes.filter((s) => !s.videoAssetId && s.imageAssetId && !runningScenes.has(s.id));

  return (
    <Page>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <BackToProject project={project} />
          <h1 className="mt-1.5 text-[26px] font-semibold tracking-tight text-ink-50">Animation</h1>
        </div>
        <VideoStatus />
      </div>

      {!checking && !configured.length && <VideoSetupNotice className="mb-5" />}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
          <ClipForm
            draft={draft}
            onChange={change}
            configured={configured}
            canRender={canRender}
            projectId={project.id}
            sceneOptions={board.scenes.map((s) => ({ id: s.id, label: sceneLabel(s) }))}
            onPickScene={pickScene}
            onSubmit={submit}
          />
        </div>

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-1 border-b border-ink-800" role="tablist">
            {(
              [
                ["scenes", `Scenes · ${board.scenes.length}`],
                ["clips", `Clips${running ? ` · ${running} running` : ` · ${jobs.length}`}`],
              ] as [Tab, string][]
            ).map(([t, label]) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx("-mb-px border-b-2 px-3 py-2 text-[13px] font-medium", tab === t ? "border-ember-500 text-ink-50" : "border-transparent text-ink-400 hover:text-ink-100")}>
                {label}
              </button>
            ))}
          </div>

          {tab === "scenes" && (
            <ScenesPanel
              project={project}
              scenes={board.scenes}
              sceneLabel={sceneLabel}
              runningScenes={runningScenes}
              canRender={canRender}
              aiReady={!!model}
              pendingCount={pending.length}
              onSetUp={(s) => {
                setDraft((d) => draftForScene(s, d, !!model));
                if (typeof window !== "undefined" && window.innerWidth < 1024) window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              onQuick={quickMotion}
              onBatch={() => setBatch(pending)}
              onSetClip={(sceneId, assetId) => void setSceneClip(sceneId, assetId)}
            />
          )}

          {tab === "clips" && (
            <ClipList
              jobs={jobs}
              now={now?.getTime() ?? 0}
              scenes={board.scenes}
              sceneLabel={sceneLabel}
              onUseForScene={(sceneId, assetId) => {
                void setSceneClip(sceneId, assetId);
                toast("Set as the scene's clip.", "success");
              }}
              onReuse={reuse}
              onRetry={retry}
            />
          )}
        </div>
      </div>

      <BatchDialog scenes={batch} model={model} draft={draft} canRender={canRender} onClose={() => setBatch(null)} onRun={(list, useAi) => runBatch(list, useAi)} />
    </Page>
  );
}

/* ----------------------------------- Batch ----------------------------------- */

function BatchDialog({ scenes, model, draft, canRender, onClose, onRun }: { scenes: Scene[] | null; model: VideoModel | null; draft: ClipDraft; canRender: boolean; onClose: () => void; onRun: (scenes: Scene[], useAi: boolean) => void }) {
  const [useAi, setUseAi] = useState(false);
  const list = scenes ?? [];
  const aiScenes = list.filter((s) => suggestClip(s).kind === "ai");
  const aiCost = model
    ? aiScenes.reduce<number | null>((sum, s) => {
        const set = aiSettings({ ...draft, aiDuration: s.durationSec }, model);
        const c = estimateCost(model, set.duration, set.resolution, draft.audio);
        return sum === null || c === null ? null : sum + c;
      }, 0)
    : null;
  const ai = useAi && !!model && aiScenes.length > 0;
  return (
    <Dialog
      open={!!scenes}
      onClose={onClose}
      size="sm"
      title={`Animate ${list.length} scene${list.length === 1 ? "" : "s"}?`}
      description="Each scene that has an image but no clip gets one, following its suggestion. Each finished clip becomes its scene's clip."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!canRender && !ai}
            onClick={() => {
              onClose();
              onRun(list, ai);
            }}
          >
            {ai && aiCost !== null ? `Start · ~${usd(Math.round(aiCost * 100) / 100)}` : "Start"}
          </Button>
        </>
      }
    >
      <ul className="space-y-1 text-[12.5px] text-ink-300">
        <li>
          <span className="font-medium text-ink-100">{ai ? list.length - aiScenes.length : list.length}</span> pan &amp; zoom clip{(ai ? list.length - aiScenes.length : list.length) === 1 ? "" : "s"}, free, rendered here one at a time.
        </li>
        {aiScenes.length > 0 && (
          <li>
            <span className="font-medium text-ink-100">{aiScenes.length}</span> scene{aiScenes.length === 1 ? "" : "s"} describe{aiScenes.length === 1 ? "s" : ""} moving subjects.
          </li>
        )}
      </ul>
      {aiScenes.length > 0 && (
        <label className={cx("mt-3 flex items-start gap-2 rounded-lg border border-ink-800 p-3 text-[12.5px]", model ? "text-ink-200" : "text-ink-500")}>
          <input type="checkbox" disabled={!model} checked={useAi && !!model} onChange={(e) => setUseAi(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-ember-500)]" />
          <span>
            Use AI video for those {aiScenes.length} with {model ? model.label : "an AI provider (not set up)"}
            {model && (aiCost !== null ? `: estimated ${usd(Math.round(aiCost * 100) / 100)} in total, from the provider's published price.` : ": the provider publishes no API price.")} Otherwise they get pan &amp; zoom too.
          </span>
        </label>
      )}
      {!canRender && <p className="mt-3 text-[12px] text-amber-400">This browser can&apos;t encode video, so pan &amp; zoom clips can&apos;t be rendered here.</p>}
    </Dialog>
  );
}

/* ----------------------------------- Scenes ----------------------------------- */

function SuggestionLine({ sug, aiReady }: { sug: ClipSuggestion; aiReady: boolean }) {
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-[12px] text-ink-400">
      <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-amber-400" />
      <span>
        <span className="font-medium text-ink-200">Suggested: {sug.kind === "ai" ? "AI video" : `pan & zoom (${motionLabel(sug.move).toLowerCase()})`}.</span> {sug.reason}
        {sug.kind === "ai" && !aiReady ? ` AI video isn't set up, so pan & zoom (${motionLabel(sug.move).toLowerCase()}) is the free fallback.` : ""}
      </span>
    </p>
  );
}

function ScenesPanel({
  project,
  scenes,
  sceneLabel,
  runningScenes,
  canRender,
  aiReady,
  pendingCount,
  onSetUp,
  onQuick,
  onBatch,
  onSetClip,
}: {
  project: Project;
  scenes: Scene[];
  sceneLabel: (s: Scene) => string;
  runningScenes: Set<string | null>;
  canRender: boolean;
  aiReady: boolean;
  pendingCount: number;
  onSetUp: (s: Scene) => void;
  onQuick: (s: Scene) => void;
  onBatch: () => void;
  onSetClip: (sceneId: string, assetId: string | null) => void;
}) {
  const [picking, setPicking] = useState<string | null>(null);
  if (!scenes.length)
    return (
      <EmptyState
        icon={<LayoutPanelTop className="size-5" />}
        title="No storyboard scenes yet"
        description="Break the script into scenes first. You can still animate any image from the form."
        action={
          <ButtonLink href={`/storyboard/${project.id}`} variant="primary">
            Open Storyboard
          </ButtonLink>
        }
      />
    );
  const done = scenes.filter((s) => s.videoAssetId).length;
  const noImage = scenes.filter((s) => !s.imageAssetId).length;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <p className="text-[13px] text-ink-300">
          {done} of {scenes.length} scenes have a clip.
          {noImage > 0 && (
            <>
              {" "}
              {noImage} need{noImage === 1 ? "s" : ""} an image first —{" "}
              <Link href={`/images/${project.id}`} className="text-ember-400 hover:underline">
                Image Studio
              </Link>
              .
            </>
          )}
        </p>
        <Button size="sm" variant="primary" className="ml-auto" icon={<Clapperboard className="size-3.5" />} disabled={!pendingCount} onClick={onBatch}>
          {pendingCount ? `Animate ${pendingCount} scene${pendingCount === 1 ? "" : "s"}` : "Nothing left to animate"}
        </Button>
      </div>
      <ul className="space-y-2">
        {scenes.map((s) => {
          const sug = suggestClip(s);
          const busy = runningScenes.has(s.id);
          return (
            <li key={s.id}>
              <Panel className="flex flex-col gap-3 p-3 sm:flex-row">
                <div className="w-full shrink-0 sm:w-48">
                  {s.videoAssetId ? (
                    <AssetVideo assetId={s.videoAssetId} label={`Clip for ${sceneLabel(s)}`} className="aspect-video w-full rounded-lg" />
                  ) : s.imageAssetId ? (
                    <div className="relative">
                      <AssetImage assetId={s.imageAssetId} alt={sceneLabel(s)} className="aspect-video w-full rounded-lg" />
                      <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[10.5px] text-ink-200">{busy ? "Animating…" : "Image only"}</span>
                    </div>
                  ) : (
                    <div className="flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-ink-700 text-[11.5px] text-ink-500">
                      <ImageIcon className="size-4" /> No image yet
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[13.5px] font-semibold text-ink-100">{sceneLabel(s)}</h3>
                    <span className="font-mono text-[11px] text-ink-500">{s.durationSec}s</span>
                    {busy && <Badge tone="amber">Working</Badge>}
                    {s.videoAssetId && <Badge tone="sage">Clip chosen</Badge>}
                  </div>
                  {(s.animationPrompt || s.camera) && <p className="mt-1 line-clamp-2 text-[12.5px] text-ink-400">{[s.camera && `Camera: ${s.camera}`, s.animationPrompt].filter(Boolean).join(" · ")}</p>}
                  <SuggestionLine sug={sug} aiReady={aiReady} />
                  <div className="mt-2 flex flex-wrap gap-1">
                    <Button size="sm" variant="secondary" icon={<Clapperboard className="size-3.5" />} disabled={!s.imageAssetId || !canRender || busy} onClick={() => onQuick(s)} title={s.imageAssetId ? undefined : "Make or choose the scene's image first"}>
                      Pan &amp; zoom · free
                    </Button>
                    <Button size="sm" variant="ghost" icon={<Sparkles className="size-3.5" />} onClick={() => onSetUp(s)}>
                      Set up in form
                    </Button>
                    <Button size="sm" variant="ghost" icon={<Film className="size-3.5" />} onClick={() => setPicking(s.id)}>
                      From library
                    </Button>
                    {s.videoAssetId && (
                      <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => onSetClip(s.id, null)}>
                        Clear
                      </Button>
                    )}
                    {!s.imageAssetId && (
                      <ButtonLink size="sm" variant="ghost" href={`/images/${project.id}?scene=${s.id}`}>
                        Make image
                      </ButtonLink>
                    )}
                  </div>
                </div>
              </Panel>
            </li>
          );
        })}
      </ul>
      <ImagePickerDialog
        kind="video"
        open={!!picking}
        onClose={() => setPicking(null)}
        projectId={project.id}
        title="Choose the scene's clip"
        onPick={(assetId) => {
          if (picking) onSetClip(picking, assetId);
          setPicking(null);
        }}
      />
    </>
  );
}
