"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronDown, Clapperboard, Copy, CopyPlus, Film, ImageIcon, RefreshCw, Sparkles, Trash2, User } from "lucide-react";
import { AiRunStatus } from "@/components/ai";
import { AssetImage } from "@/components/images/shared";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { parseModelJson } from "@/lib/ai/client";
import type { SceneField } from "@/lib/ai/protocol";
import { useAiTask } from "@/lib/ai/useAiTask";
import { ANIMATION_STYLES, composeImagePrompt, normalizeScene, sceneSummary } from "@/lib/docs";
import { cx, formatDuration } from "@/lib/format";
import type { Project, Scene, StoryboardDoc } from "@/lib/types";
import { toast } from "@/stores/toasts";

const FIELD_LABELS: Record<SceneField, string> = {
  title: "Title",
  visual: "Visual",
  imagePrompt: "Image prompt",
  animationPrompt: "Animation prompt",
  animationStyle: "Animation style",
  durationSec: "Duration",
  camera: "Camera",
  music: "Music",
  sfx: "SFX",
};

const DEFAULT_REGEN: SceneField[] = ["visual", "imagePrompt", "animationPrompt", "camera"];

interface Props {
  project: Project;
  board: StoryboardDoc;
  scene: Scene;
  index: number;
  start: number;
  expanded: boolean;
  available: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<Scene>, immediate?: boolean) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

export function SceneCard({ project, board, scene, index, start, expanded, available, onToggle, onChange, onMove, onDuplicate, onDelete }: Props) {
  const uid = useId();
  const [regenOpen, setRegenOpen] = useState(false);
  const total = board.scenes.length;

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(composeImagePrompt(scene, board, project.exportSettings.aspect));
      toast("Image prompt copied, with style and character details.", "success");
    } catch {
      toast("Clipboard access was blocked by the browser.", "error");
    }
  };

  const text = (field: keyof Scene, label: string, rows = 2, hint?: string) => (
    <Field label={label} htmlFor={`${uid}-${field}`} hint={hint}>
      <Textarea id={`${uid}-${field}`} rows={rows} className="min-h-0" value={scene[field] as string} onChange={(e) => onChange({ [field]: e.target.value })} />
    </Field>
  );

  return (
    <li className={cx("rounded-[var(--radius-panel)] border bg-ink-900 transition-colors", expanded ? "border-ink-700" : "border-ink-800")}>
      <div className="flex items-start gap-3 p-3.5 sm:p-4">
        <button type="button" onClick={onToggle} aria-expanded={expanded} aria-controls={`${uid}-body`} className="group flex min-w-0 flex-1 items-start gap-3 text-left">
          <span className="flex size-9 shrink-0 flex-col items-center justify-center rounded-lg border border-ink-700 bg-ink-850 font-mono text-[12px] leading-none text-ink-100">
            {index + 1}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-[14px] font-medium text-ink-50">{scene.title || `Scene ${index + 1}`}</span>
              <span className="font-mono text-[11px] text-ink-500">
                {formatDuration(start)} · {scene.durationSec}s
              </span>
              {scene.videoAssetId && (
                <span className="inline-flex items-center gap-1 text-[11px] text-sage-400">
                  <Film className="size-3" /> Clip
                </span>
              )}
              {scene.characterIds.length > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] text-ink-400">
                  <User className="size-3" />
                  {scene.characterIds.map((id) => board.characters.find((c) => c.id === id)?.name).filter(Boolean).join(", ")}
                </span>
              )}
            </span>
            <span className={cx("mt-1 block text-[13px] leading-relaxed text-ink-300", !expanded && "line-clamp-2")}>{scene.narration || <em className="text-ink-500">No narration</em>}</span>
            {!expanded && scene.visual && <span className="mt-1 block truncate text-[12px] text-ink-500">Visual: {scene.visual}</span>}
          </span>
          <ChevronDown className={cx("mt-1 size-4 shrink-0 text-ink-500 transition-transform", expanded && "rotate-180")} />
        </button>
        {scene.imageAssetId && <AssetImage assetId={scene.imageAssetId} alt={`Image for scene ${index + 1}`} className="hidden aspect-video w-28 shrink-0 rounded-md border border-ink-800 sm:block" />}
      </div>

      {expanded && (
        <div id={`${uid}-body`} className="space-y-4 border-t border-ink-800 p-4">
          <div className="flex flex-wrap items-center gap-1">
            <Button size="sm" variant="secondary" icon={<RefreshCw className="size-3.5" />} disabled={!available} onClick={() => setRegenOpen((v) => !v)} aria-expanded={regenOpen}>
              Regenerate…
            </Button>
            <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => void copyPrompt()} disabled={!scene.imagePrompt.trim()}>
              Copy image prompt
            </Button>
            <Link href={`/images/${project.id}?scene=${scene.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] text-ink-200 hover:bg-ink-800">
              <ImageIcon className="size-3.5" /> {scene.imageAssetId ? "Change image" : "Generate image"}
            </Link>
            <Link href={`/animation/${project.id}?scene=${scene.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] text-ink-200 hover:bg-ink-800">
              <Clapperboard className="size-3.5" /> {scene.videoAssetId ? "Change clip" : "Animate"}
            </Link>
            <span className="ml-auto flex items-center gap-0.5">
              <Button size="sm" variant="ghost" aria-label="Move scene up" disabled={index === 0} onClick={() => onMove(-1)}>
                <ArrowUp className="size-3.5" />
              </Button>
              <Button size="sm" variant="ghost" aria-label="Move scene down" disabled={index === total - 1} onClick={() => onMove(1)}>
                <ArrowDown className="size-3.5" />
              </Button>
              <Button size="sm" variant="ghost" aria-label="Duplicate scene" onClick={onDuplicate}>
                <CopyPlus className="size-3.5" />
              </Button>
              <Button size="sm" variant="ghost" aria-label="Delete scene" onClick={onDelete} className="hover:text-rose-400">
                <Trash2 className="size-3.5" />
              </Button>
            </span>
          </div>

          {regenOpen && <RegeneratePanel project={project} board={board} scene={scene} index={index} onApply={(patch) => { onChange(patch, true); setRegenOpen(false); }} onClose={() => setRegenOpen(false)} />}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="space-y-4">
              <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-3">
                <Field label="Title" htmlFor={`${uid}-title`}>
                  <Input id={`${uid}-title`} value={scene.title} onChange={(e) => onChange({ title: e.target.value })} />
                </Field>
                <Field label="Seconds" htmlFor={`${uid}-dur`}>
                  <Input
                    id={`${uid}-dur`}
                    type="number"
                    min={1}
                    max={600}
                    value={scene.durationSec}
                    onChange={(e) => {
                      const v = Math.round(Number(e.target.value));
                      if (v >= 1) onChange({ durationSec: Math.min(600, v) });
                    }}
                  />
                </Field>
              </div>
              {text("narration", "Narration", 4)}
              {text("visual", "Visual description", 3)}
              {text("notes", "Notes", 2)}
            </div>
            <div className="space-y-4">
              {text("imagePrompt", "Image prompt", 4, "Style and character descriptions are added when copied or exported.")}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Animation style" htmlFor={`${uid}-astyle`}>
                  <Input id={`${uid}-astyle`} list={`${uid}-astyles`} value={scene.animationStyle} onChange={(e) => onChange({ animationStyle: e.target.value })} />
                  <datalist id={`${uid}-astyles`}>
                    {ANIMATION_STYLES.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </Field>
                <Field label="Camera" htmlFor={`${uid}-camera`}>
                  <Input id={`${uid}-camera`} value={scene.camera} onChange={(e) => onChange({ camera: e.target.value })} />
                </Field>
              </div>
              {text("animationPrompt", "Animation prompt", 2)}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Music" htmlFor={`${uid}-music`}>
                  <Input id={`${uid}-music`} value={scene.music} onChange={(e) => onChange({ music: e.target.value })} />
                </Field>
                <Field label="Sound effects" htmlFor={`${uid}-sfx`}>
                  <Input id={`${uid}-sfx`} value={scene.sfx} onChange={(e) => onChange({ sfx: e.target.value })} />
                </Field>
              </div>
              {board.characters.length > 0 && (
                <fieldset>
                  <legend className="mb-1.5 text-[13px] font-medium text-ink-200">Characters in this scene</legend>
                  <div className="flex flex-wrap gap-1.5">
                    {board.characters.map((c) => {
                      const on = scene.characterIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => onChange({ characterIds: on ? scene.characterIds.filter((x) => x !== c.id) : [...scene.characterIds, c.id] }, true)}
                          className={cx("rounded-full border px-2.5 py-1 text-[12px] transition-colors", on ? "border-ember-600 bg-ember-900 text-ember-300" : "border-ink-700 text-ink-300 hover:border-ink-600")}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}
            </div>
          </div>
        </div>
      )}
    </li>
  );
}

function RegeneratePanel({ project, board, scene, index, onApply, onClose }: { project: Project; board: StoryboardDoc; scene: Scene; index: number; onApply: (patch: Partial<Scene>) => void; onClose: () => void }) {
  const ai = useAiTask();
  const [fields, setFields] = useState<SceneField[]>(DEFAULT_REGEN);
  const [instruction, setInstruction] = useState("");
  const [proposal, setProposal] = useState<Partial<Scene> | null>(null);

  const run = async () => {
    setProposal(null);
    const prev = board.scenes[index - 1];
    const next = board.scenes[index + 1];
    const result = await ai.run("storyboard.scene", {
      brief: { name: project.name, niche: project.niche, description: project.description },
      visualStyle: board.visualStyle,
      aspect: project.exportSettings.aspect,
      characters: board.characters,
      scene: { ...scene },
      previous: prev ? sceneSummary(prev, index - 1) : "",
      next: next ? sceneSummary(next, index + 1) : "",
      fields,
      instruction,
    });
    if (!result) return;
    try {
      const fresh = normalizeScene(parseModelJson(result.text));
      const patch: Partial<Scene> = {};
      for (const f of fields) (patch as Record<string, unknown>)[f] = fresh[f];
      setProposal(patch);
    } catch (e) {
      ai.fail(e instanceof Error ? e.message : "Could not read the model's response.");
    }
  };

  return (
    <div className="rounded-xl border border-ember-900 bg-ink-850 p-3.5">
      <fieldset>
        <legend className="text-[13px] font-medium text-ink-100">Regenerate fields</legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(Object.keys(FIELD_LABELS) as SceneField[]).map((f) => {
            const on = fields.includes(f);
            return (
              <button key={f} type="button" aria-pressed={on} onClick={() => setFields(on ? fields.filter((x) => x !== f) : [...fields, f])} className={cx("rounded-full border px-2.5 py-1 text-[12px]", on ? "border-ember-600 bg-ember-900 text-ember-300" : "border-ink-700 text-ink-300 hover:border-ink-600")}>
                {FIELD_LABELS[f]}
              </button>
            );
          })}
        </div>
      </fieldset>
      <p className="mt-2 text-[11.5px] text-ink-500">Narration is never rewritten here — edit it in Script Studio or directly above.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Input value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Direction, e.g. “night scene, wider shot”" aria-label="Direction for regeneration" className="h-9 min-w-0 flex-1" />
        <Button size="sm" variant="primary" icon={<Sparkles className="size-3.5" />} disabled={ai.running || fields.length === 0} onClick={() => void run()} className="h-9">
          Regenerate
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose} className="h-9">
          Close
        </Button>
      </div>
      <div className="mt-3">
        <AiRunStatus state={ai} onStop={ai.stop} onRetry={() => void run()} label="Revising scene" />
      </div>
      {proposal && (
        <div className="mt-3 space-y-2">
          {(Object.keys(proposal) as SceneField[]).map((f) => (
            <div key={f} className="grid gap-2 rounded-lg border border-ink-800 p-2.5 text-[12.5px] sm:grid-cols-[120px_minmax(0,1fr)]">
              <span className="font-medium text-ink-300">{FIELD_LABELS[f]}</span>
              <div>
                <p className="text-ink-500 line-through decoration-ink-600">{String(scene[f] || "—")}</p>
                <p className="mt-1 text-ink-50">{String(proposal[f] || "—")}</p>
              </div>
            </div>
          ))}
          <div className="flex gap-2">
            <Button size="sm" variant="primary" onClick={() => onApply(proposal)}>
              Apply changes
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setProposal(null); ai.reset(); }}>
              Discard
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
