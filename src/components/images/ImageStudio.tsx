"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ImageIcon, ImagePlus, LayoutPanelTop, Sparkles, UserRound, X } from "lucide-react";
import { use, useEffect, useMemo, useState } from "react";
import { BackToProject, ProjectScoped } from "@/components/projects/ProjectScoped";
import { Badge, Button, ButtonLink, Dialog, EmptyState, Page, Panel } from "@/components/ui";
import { normalizeStoryboard } from "@/lib/docs";
import { cx } from "@/lib/format";
import { ASPECTS, IMAGE_PROVIDER_IDS, imageModel, type ImageAspect, type ImageProviderId, type ImageQuality } from "@/lib/images/protocol";
import { scenePrompt, sceneReferences } from "@/lib/images/scene";
import { STYLE_PRESETS } from "@/lib/images/styles";
import { useImageProviders } from "@/lib/images/useImageProviders";
import type { Character, ImageJob, Project, Scene } from "@/lib/types";
import { useClientDate } from "@/lib/useClientDate";
import { useImageJobs, type NewImageJob } from "@/stores/imageJobs";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { effectiveModel, GenerateForm, type Draft } from "./GenerateForm";
import { ImageViewer, JobList } from "./Results";
import { AssetImage, ImagePickerDialog, ImageSetupNotice, ImageStatus } from "./shared";

export function ImageStudio({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectScoped id={id} backHref="/images" backLabel="Choose another project">
      {(project) => <Studio key={project.id} project={project} />}
    </ProjectScoped>
  );
}

/* ------------------------------ Remembered settings ------------------------------ */

const PREFS_KEY = "kiln.imagePrefs";
type Prefs = Pick<Draft, "provider" | "model" | "style" | "aspect" | "quality" | "count">;

function readPrefs(): Partial<Prefs> {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Record<string, unknown>;
    const out: Partial<Prefs> = {};
    if ((IMAGE_PROVIDER_IDS as readonly string[]).includes(raw.provider as string)) out.provider = raw.provider as ImageProviderId;
    if (typeof raw.model === "string" && imageModel(raw.model)) out.model = raw.model;
    if (STYLE_PRESETS.some((s) => s.id === raw.style)) out.style = raw.style as string;
    if ((ASPECTS as readonly string[]).includes(raw.aspect as string)) out.aspect = raw.aspect as ImageAspect;
    if (["low", "medium", "high"].includes(raw.quality as string)) out.quality = raw.quality as ImageQuality;
    if (typeof raw.count === "number" && raw.count >= 1 && raw.count <= 4) out.count = raw.count;
    return out;
  } catch {
    return {};
  }
}

function writePrefs(d: Draft) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ provider: d.provider, model: d.model, style: d.style, aspect: d.aspect, quality: d.quality, count: d.count }));
  } catch {
    /* storage full or blocked: preferences are optional */
  }
}

/* ----------------------------------- Studio ----------------------------------- */

type Tab = "results" | "scenes" | "characters";

function Studio({ project }: { project: Project }) {
  const search = useSearchParams();
  const { configured, loading: checking } = useImageProviders();
  const { jobs: allJobs, load, run } = useImageJobs();
  const updateProject = useProjects((s) => s.update);
  const now = useClientDate();

  const board = useMemo(() => normalizeStoryboard(project.storyboard), [project.storyboard]);
  const sceneLabel = (s: Scene) => `Scene ${board.scenes.indexOf(s) + 1}${s.title ? ` · ${s.title}` : ""}`;
  const sceneTitle = (id: string | null) => {
    const s = id ? board.scenes.find((x) => x.id === id) : undefined;
    return s ? sceneLabel(s) : null;
  };

  const [draft, setDraft] = useState<Draft>(() => {
    const prefs = readPrefs();
    const scene = board.scenes.find((s) => s.id === search.get("scene"));
    const aspect = project.exportSettings.aspect;
    return {
      provider: prefs.provider ?? null,
      model: prefs.model ?? "",
      prompt: scene ? scenePrompt(scene, board) : "",
      style: prefs.style ?? "none",
      negative: "",
      aspect: prefs.aspect ?? ((ASPECTS as readonly string[]).includes(aspect) ? (aspect as ImageAspect) : "16:9"),
      count: prefs.count ?? 2,
      seed: "",
      quality: prefs.quality ?? "medium",
      inputAssetIds: scene ? sceneReferences(scene, board, 6) : [],
      strength: 0.6,
      sceneId: scene?.id ?? null,
    };
  });
  const [tab, setTab] = useState<Tab>("results");
  const [viewing, setViewing] = useState<{ assetId: string; job: ImageJob | null } | null>(null);
  const [batch, setBatch] = useState<Scene[] | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  const model = effectiveModel(draft, configured);
  const jobs = useMemo(() => allJobs.filter((j) => j.projectId === project.id), [allJobs, project.id]);
  const running = jobs.filter((j) => j.status === "running").length;

  const change = (patch: Partial<Draft>) => {
    setDraft((d) => {
      const next = { ...d, ...patch };
      if ("provider" in patch || "model" in patch || "style" in patch || "aspect" in patch || "quality" in patch || "count" in patch) writePrefs(next);
      return next;
    });
  };

  /* ---------------------------- Project updates ---------------------------- */

  /** Always edits the latest stored storyboard, not this render's copy. */
  const editBoard = (fn: (b: ReturnType<typeof normalizeStoryboard>) => ReturnType<typeof normalizeStoryboard>) => {
    const latest = useProjects.getState().projects.find((p) => p.id === project.id) ?? project;
    const b = normalizeStoryboard(latest.storyboard);
    return updateProject(project.id, { storyboard: { ...fn(b), updatedAt: Date.now() } });
  };
  const setSceneImage = (sceneId: string, assetId: string | null) => editBoard((b) => ({ ...b, scenes: b.scenes.map((s) => (s.id === sceneId ? { ...s, imageAssetId: assetId } : s)) }));
  const setReference = (characterId: string, assetId: string | null) => editBoard((b) => ({ ...b, characters: b.characters.map((c) => (c.id === characterId ? { ...c, referenceAssetId: assetId } : c)) }));

  /** A scene's first generated image becomes its picture if it has none yet. */
  const assignToScene = (job: ImageJob) => {
    if (!job.sceneId || !job.assetIds[0]) return;
    const latest = useProjects.getState().projects.find((p) => p.id === project.id);
    const scene = normalizeStoryboard(latest?.storyboard).scenes.find((s) => s.id === job.sceneId);
    if (scene && !scene.imageAssetId) void setSceneImage(scene.id, job.assetIds[0]);
  };

  /* -------------------------------- Running -------------------------------- */

  const start = (params: NewImageJob) => {
    void run(params, assignToScene).catch((e) => toast(e instanceof Error ? e.message : "Could not start.", "error"));
  };

  const generate = () => {
    if (!model) return;
    const seed = draft.seed ? Number(draft.seed) : null;
    const inputs = draft.inputAssetIds.slice(0, model.imageInputs);
    start({
      projectId: project.id,
      sceneId: draft.sceneId,
      provider: model.provider,
      model: model.id,
      prompt: draft.prompt,
      style: draft.style,
      negative: draft.negative,
      aspect: draft.aspect,
      count: draft.count,
      seed: model.seed ? seed : null,
      quality: model.quality ? draft.quality : null,
      inputAssetIds: inputs,
      strength: model.strength && inputs.length ? draft.strength : null,
    });
    setTab("results");
  };

  const rerun = (job: ImageJob) => {
    if (!configured.includes(job.provider)) return toast("That provider is no longer configured on the server.", "error");
    start({ ...job, seed: null });
  };

  const reuse = (job: ImageJob) => {
    change({
      provider: job.provider,
      model: job.model,
      prompt: job.prompt,
      style: job.style,
      negative: job.negative,
      aspect: job.aspect,
      count: job.count,
      seed: job.seed === null ? "" : String(job.seed),
      quality: job.quality ?? draft.quality,
      inputAssetIds: job.inputAssetIds,
      strength: job.strength ?? draft.strength,
      sceneId: job.sceneId,
    });
    toast("Settings loaded into the form.", "success");
  };

  const pickScene = (sceneId: string) => {
    const scene = board.scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    change({ sceneId, prompt: scenePrompt(scene, board), inputAssetIds: sceneReferences(scene, board, model?.imageInputs ?? 0) });
  };

  const sceneJobParams = (scene: Scene): NewImageJob | null => {
    if (!model) return null;
    const refs = sceneReferences(scene, board, model.imageInputs);
    if (model.imageRequired && !refs.length) return null;
    return {
      projectId: project.id,
      sceneId: scene.id,
      provider: model.provider,
      model: model.id,
      prompt: scenePrompt(scene, board),
      style: draft.style,
      negative: draft.negative,
      aspect: draft.aspect,
      count: 1,
      seed: null,
      quality: model.quality ? draft.quality : null,
      inputAssetIds: refs,
      strength: null,
    };
  };

  const runBatch = (scenes: Scene[]) => {
    let started = 0;
    for (const s of scenes) {
      const p = sceneJobParams(s);
      if (p) {
        start(p);
        started++;
      }
    }
    const skipped = scenes.length - started;
    toast(skipped ? `Started ${started} scene${started === 1 ? "" : "s"}; ${skipped} skipped (no character reference to edit).` : `Started ${started} scene image${started === 1 ? "" : "s"}.`, skipped ? "error" : "success");
    setTab("results");
  };

  const missing = board.scenes.filter((s) => !s.imageAssetId && (s.imagePrompt.trim() || s.visual.trim() || s.narration.trim()));
  const runningScenes = new Set(jobs.filter((j) => j.status === "running" && j.sceneId).map((j) => j.sceneId));

  return (
    <Page>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <BackToProject project={project} />
          <h1 className="mt-1.5 text-[26px] font-semibold tracking-tight text-ink-50">Images</h1>
        </div>
        <ImageStatus />
      </div>

      {!checking && !configured.length && <ImageSetupNotice className="mb-5" />}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
          <GenerateForm
            draft={draft}
            onChange={change}
            configured={configured}
            projectId={project.id}
            sceneOptions={board.scenes.map((s) => ({ id: s.id, label: sceneLabel(s) }))}
            onPickScene={pickScene}
            onGenerate={generate}
          />
        </div>

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-1 border-b border-ink-800" role="tablist">
            {(
              [
                ["results", `Results${running ? ` · ${running} running` : ""}`],
                ["scenes", `Scenes · ${board.scenes.length}`],
                ["characters", `Characters · ${board.characters.length}`],
              ] as [Tab, string][]
            ).map(([t, label]) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx("-mb-px border-b-2 px-3 py-2 text-[13px] font-medium", tab === t ? "border-ember-500 text-ink-50" : "border-transparent text-ink-400 hover:text-ink-100")}>
                {label}
              </button>
            ))}
          </div>

          {tab === "results" && <JobList jobs={jobs} now={now?.getTime() ?? 0} sceneTitle={sceneTitle} onOpen={(assetId, job) => setViewing({ assetId, job })} onReuse={reuse} onRerun={rerun} />}

          {tab === "scenes" && (
            <ScenesPanel
              project={project}
              scenes={board.scenes}
              sceneLabel={sceneLabel}
              missing={missing}
              runningScenes={runningScenes}
              canGenerate={!!model}
              onUsePrompt={(s) => pickScene(s.id)}
              onGenerate={(s) => {
                const p = sceneJobParams(s);
                if (!p) return toast(`${model?.label ?? "This model"} needs a character reference image to edit. Add one in Characters, or pick another model.`, "error");
                start(p);
              }}
              onBatch={() => setBatch(missing)}
              onSetImage={(sceneId, assetId) => void setSceneImage(sceneId, assetId)}
              onOpen={(assetId) => setViewing({ assetId, job: null })}
            />
          )}

          {tab === "characters" && <CharactersPanel project={project} characters={board.characters} onSetReference={(cid, aid) => void setReference(cid, aid)} />}
        </div>
      </div>

      <ImageViewer
        open={!!viewing}
        assetId={viewing?.assetId ?? null}
        job={viewing?.job ?? null}
        scenes={board.scenes}
        characters={board.characters}
        sceneLabel={sceneLabel}
        canUseAsInput={!!model && model.imageInputs > 0}
        onClose={() => setViewing(null)}
        onUseForScene={(sceneId, assetId) => {
          void setSceneImage(sceneId, assetId);
          toast(`Set as the image for ${sceneTitle(sceneId)}.`, "success");
        }}
        onSetReference={(cid, assetId) => {
          void setReference(cid, assetId);
          toast(`Now the reference for ${board.characters.find((c) => c.id === cid)?.name ?? "this character"}.`, "success");
        }}
        onUseAsInput={(assetId) => {
          if (!model) return;
          change({ inputAssetIds: [...draft.inputAssetIds.filter((x) => x !== assetId).slice(0, model.imageInputs - 1), assetId] });
          setViewing(null);
          toast("Added to the form as an input image.", "success");
        }}
        onDeleted={(assetId) => {
          change({ inputAssetIds: draft.inputAssetIds.filter((x) => x !== assetId) });
        }}
      />

      <Dialog
        open={!!batch}
        onClose={() => setBatch(null)}
        size="sm"
        title={`Generate images for ${batch?.length ?? 0} scenes?`}
        description={
          model ? (
            <>
              One image per scene with {model.label} ({model.cost}). Each scene’s prompt, its characters’ descriptions{model.imageInputs ? " and reference images" : ""}, and the style and shape from the form are used. The first image of each becomes the scene’s picture.
            </>
          ) : (
            "No provider is configured."
          )
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setBatch(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!model}
              onClick={() => {
                const list = batch ?? [];
                setBatch(null);
                runBatch(list);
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

/* ----------------------------------- Scenes ----------------------------------- */

function ScenesPanel({
  project,
  scenes,
  sceneLabel,
  missing,
  runningScenes,
  canGenerate,
  onUsePrompt,
  onGenerate,
  onBatch,
  onSetImage,
  onOpen,
}: {
  project: Project;
  scenes: Scene[];
  sceneLabel: (s: Scene) => string;
  missing: Scene[];
  runningScenes: Set<string | null>;
  canGenerate: boolean;
  onUsePrompt: (s: Scene) => void;
  onGenerate: (s: Scene) => void;
  onBatch: () => void;
  onSetImage: (sceneId: string, assetId: string | null) => void;
  onOpen: (assetId: string) => void;
}) {
  const [picking, setPicking] = useState<string | null>(null);
  if (!scenes.length)
    return (
      <EmptyState
        icon={<LayoutPanelTop className="size-5" />}
        title="No storyboard scenes yet"
        description="Break the script into scenes first; each scene’s image prompt can then be generated here."
        action={
          <ButtonLink href={`/storyboard/${project.id}`} variant="primary">
            Open Storyboard
          </ButtonLink>
        }
      />
    );
  const done = scenes.filter((s) => s.imageAssetId).length;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <p className="text-[13px] text-ink-300">
          {done} of {scenes.length} scenes have an image.
        </p>
        <Button size="sm" variant="primary" className="ml-auto" icon={<Sparkles className="size-3.5" />} disabled={!canGenerate || !missing.length} onClick={onBatch}>
          {missing.length ? `Generate ${missing.length} missing` : "Every scene has an image"}
        </Button>
      </div>
      <ul className="space-y-2">
        {scenes.map((s) => (
          <li key={s.id}>
            <Panel className="flex flex-col gap-3 p-3 sm:flex-row">
              <div className="w-full shrink-0 sm:w-44">
                {s.imageAssetId ? (
                  <button type="button" onClick={() => onOpen(s.imageAssetId!)} className="block w-full overflow-hidden rounded-lg border border-ink-800 hover:border-ember-500" aria-label={`Open image for ${sceneLabel(s)}`}>
                    <AssetImage assetId={s.imageAssetId} alt={sceneLabel(s)} className="aspect-video w-full" />
                  </button>
                ) : (
                  <div className="flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-ink-700 text-[11.5px] text-ink-500">
                    <ImageIcon className="size-4" />
                    {runningScenes.has(s.id) ? "Generating…" : "No image"}
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[13.5px] font-semibold text-ink-100">{sceneLabel(s)}</h3>
                  {runningScenes.has(s.id) && <Badge tone="amber">Generating</Badge>}
                </div>
                <p className="mt-1 line-clamp-3 text-[12.5px] text-ink-400">{s.imagePrompt || s.visual || s.narration || "No prompt or description yet."}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  <Button size="sm" variant="secondary" icon={<Sparkles className="size-3.5" />} disabled={!canGenerate} onClick={() => onGenerate(s)}>
                    Generate
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => onUsePrompt(s)}>
                    Edit prompt first
                  </Button>
                  <Button size="sm" variant="ghost" icon={<ImagePlus className="size-3.5" />} onClick={() => setPicking(s.id)}>
                    From library
                  </Button>
                  {s.imageAssetId && (
                    <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => onSetImage(s.id, null)}>
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            </Panel>
          </li>
        ))}
      </ul>
      <ImagePickerDialog
        open={!!picking}
        onClose={() => setPicking(null)}
        projectId={project.id}
        title="Choose the scene’s image"
        onPick={(assetId) => {
          if (picking) onSetImage(picking, assetId);
          setPicking(null);
        }}
      />
    </>
  );
}

/* --------------------------------- Characters --------------------------------- */

function CharactersPanel({ project, characters, onSetReference }: { project: Project; characters: Character[]; onSetReference: (characterId: string, assetId: string | null) => void }) {
  const [picking, setPicking] = useState<string | null>(null);
  if (!characters.length)
    return (
      <EmptyState
        icon={<UserRound className="size-5" />}
        title="No characters yet"
        description="Recurring characters are defined on the storyboard. Give each a reference image here to keep them looking the same."
        action={
          <ButtonLink href={`/storyboard/${project.id}`} variant="primary">
            Open Storyboard
          </ButtonLink>
        }
      />
    );
  return (
    <>
      <p className="mb-3 text-[12.5px] leading-relaxed text-ink-400">
        A character’s description is always added to scene prompts. Their reference image is also sent to models that accept input images (GPT Image: up to 6; Kontext and FLUX on Replicate: 1). Kontext edits the reference into the scene,
        which keeps faces most consistent.
      </p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {characters.map((c) => (
          <li key={c.id}>
            <Panel className="flex gap-3 p-3">
              <div className="size-24 shrink-0">
                {c.referenceAssetId ? (
                  <AssetImage assetId={c.referenceAssetId} alt={`${c.name} reference`} className="size-24 rounded-lg" />
                ) : (
                  <div className="flex size-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-ink-700 text-[11px] text-ink-500">
                    <UserRound className="size-4" /> No reference
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-[13.5px] font-semibold text-ink-100">{c.name}</h3>
                <p className="mt-0.5 line-clamp-3 text-[12px] text-ink-400">{c.appearance || "No description yet."}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  <Button size="sm" variant="secondary" onClick={() => setPicking(c.id)}>
                    {c.referenceAssetId ? "Change" : "Choose image"}
                  </Button>
                  {c.referenceAssetId && (
                    <Button size="sm" variant="ghost" onClick={() => onSetReference(c.id, null)}>
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            </Panel>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[12px] text-ink-500">
        Tip: generate a clear, front-facing portrait of each character first, then open it and choose “Make it a character’s reference”. <Link href={`/storyboard/${project.id}`} className="text-ember-400 hover:underline">Edit characters on the storyboard</Link>.
      </p>
      <ImagePickerDialog
        open={!!picking}
        onClose={() => setPicking(null)}
        projectId={project.id}
        title="Choose a reference image"
        onPick={(assetId) => {
          if (picking) onSetReference(picking, assetId);
          setPicking(null);
        }}
      />
    </>
  );
}
