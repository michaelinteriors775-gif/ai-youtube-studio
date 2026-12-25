"use client";

import { Clapperboard, ImagePlus, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { AssetImage, ImagePickerDialog } from "@/components/images/shared";
import { Button, Field, Input, Panel, Select, Textarea } from "@/components/ui";
import { cx } from "@/lib/format";
import { MOTION_MOVES, type MotionMove } from "@/lib/video/motion";
import { estimateCost, VIDEO_ASPECTS, VIDEO_PROVIDER_IDS, VIDEO_PROVIDER_NAMES, videoModel, videoModelsFor, type VideoAspect, type VideoModel, type VideoProviderId } from "@/lib/video/protocol";
import { usd } from "./shared";

export const MOTION_DURATIONS = [3, 4, 5, 6, 8, 10, 12, 15, 20];

export interface ClipDraft {
  method: "motion" | "ai";
  sceneId: string | null;
  imageAssetId: string | null;
  aspect: VideoAspect;
  // Pan & zoom
  move: MotionMove;
  intensity: number;
  motionDuration: number;
  motionResolution: "720p" | "1080p";
  // AI
  provider: VideoProviderId | null;
  model: string;
  prompt: string;
  negative: string;
  aiDuration: number;
  aiResolution: string;
  audio: boolean;
  seed: string;
}

/** The provider/model the form will actually use, given what the server has configured. */
export function effectiveVideoModel(draft: ClipDraft, configured: VideoProviderId[]): VideoModel | null {
  const provider = draft.provider && configured.includes(draft.provider) ? draft.provider : (configured[0] ?? null);
  if (!provider) return null;
  const m = videoModel(draft.model);
  return m && m.provider === provider ? m : videoModelsFor(provider)[0];
}

/** Duration/resolution valid for the model (falls back to its defaults). */
export function aiSettings(draft: ClipDraft, model: VideoModel) {
  return {
    duration: model.durations.includes(draft.aiDuration) ? draft.aiDuration : model.defaultDuration,
    resolution: model.resolutions.includes(draft.aiResolution) ? draft.aiResolution : model.defaultResolution,
    aspect: model.aspects ? (model.aspects.includes(draft.aspect) ? draft.aspect : model.aspects[0]) : null,
  };
}

export function ClipForm({
  draft,
  onChange,
  configured,
  canRender,
  projectId,
  sceneOptions,
  onPickScene,
  onSubmit,
}: {
  draft: ClipDraft;
  onChange: (patch: Partial<ClipDraft>) => void;
  configured: VideoProviderId[];
  canRender: boolean;
  projectId: string;
  sceneOptions: { id: string; label: string }[];
  onPickScene: (sceneId: string | null) => void;
  onSubmit: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const model = effectiveVideoModel(draft, configured);
  const ai = model ? aiSettings(draft, model) : null;
  const estimate = model && ai ? estimateCost(model, ai.duration, ai.resolution, draft.audio) : null;
  const rate = model && ai ? model.pricePerSecond(ai.resolution, draft.audio && model.audio) : null;

  const blocker =
    draft.method === "motion"
      ? !canRender
        ? "This browser can't encode video. Use a current Chrome, Edge or Safari."
        : !draft.imageAssetId
          ? "Choose a start image."
          : null
      : !model
        ? "No AI video provider is set up."
        : model.imageRequired && !draft.imageAssetId
          ? `${model.label} animates a start image: choose one.`
          : !draft.prompt.trim()
            ? "Describe the motion."
            : draft.prompt.length > model.maxPrompt
              ? `Prompt too long for ${model.label} (max ${model.maxPrompt.toLocaleString()}).`
              : null;

  return (
    <Panel className="p-4">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!blocker) onSubmit();
        }}
      >
        {sceneOptions.length > 0 && (
          <Field label="Storyboard scene" htmlFor="clip-scene">
            <Select id="clip-scene" value={draft.sceneId ?? ""} onChange={(e) => onPickScene(e.target.value || null)}>
              <option value="">Not linked to a scene</option>
              {sceneOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <div>
          <span className="mb-1.5 block text-[12.5px] font-medium text-ink-200">Start image</span>
          <div className="flex items-center gap-3">
            {draft.imageAssetId ? (
              <div className="relative">
                <AssetImage assetId={draft.imageAssetId} alt="Start image" className="h-20 w-32 rounded-lg" />
                <button type="button" aria-label="Remove start image" onClick={() => onChange({ imageAssetId: null })} className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-ink-700 text-ink-100 hover:bg-rose-500">
                  <X className="size-3" />
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setPicking(true)} className="flex h-20 w-32 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-ink-600 text-[11.5px] text-ink-400 hover:border-ember-500 hover:text-ink-100">
                <ImagePlus className="size-4" /> Choose
              </button>
            )}
            {draft.imageAssetId && (
              <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>
                Change
              </Button>
            )}
          </div>
        </div>

        <div role="radiogroup" aria-label="How to animate" className="grid grid-cols-2 gap-1 rounded-lg border border-ink-800 bg-ink-950/40 p-1">
          {(
            [
              ["motion", "Pan & zoom", "Free · this device"],
              ["ai", "AI video", model ? "Paid · per second" : "Not set up"],
            ] as const
          ).map(([id, label, sub]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={draft.method === id}
              onClick={() => onChange({ method: id })}
              className={cx("rounded-md px-3 py-2 text-left", draft.method === id ? "bg-ink-800 text-ink-50" : "text-ink-400 hover:text-ink-100")}
            >
              <span className="block text-[13px] font-medium">{label}</span>
              <span className="block text-[11px] text-ink-500">{sub}</span>
            </button>
          ))}
        </div>

        {draft.method === "motion" ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <Field label="Camera move" htmlFor="clip-move">
                <Select id="clip-move" value={draft.move} onChange={(e) => onChange({ move: e.target.value as MotionMove })}>
                  {MOTION_MOVES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Length" htmlFor="clip-mdur">
                <Select id="clip-mdur" value={draft.motionDuration} onChange={(e) => onChange({ motionDuration: Number(e.target.value) })}>
                  {MOTION_DURATIONS.map((d) => (
                    <option key={d} value={d}>
                      {d} seconds
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Shape" htmlFor="clip-aspect">
                <Select id="clip-aspect" value={draft.aspect} onChange={(e) => onChange({ aspect: e.target.value as VideoAspect })}>
                  {VIDEO_ASPECTS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Resolution" htmlFor="clip-mres">
                <Select id="clip-mres" value={draft.motionResolution} onChange={(e) => onChange({ motionResolution: e.target.value as "720p" | "1080p" })}>
                  <option value="720p">720p</option>
                  <option value="1080p">1080p</option>
                </Select>
              </Field>
            </div>
            <label className="block text-[12.5px] text-ink-300">
              Movement: <span className="font-mono">{draft.intensity <= 0.1 ? "subtle" : draft.intensity <= 0.2 ? "medium" : "strong"}</span>
              <input type="range" min={0.05} max={0.35} step={0.05} value={draft.intensity} onChange={(e) => onChange({ intensity: Number(e.target.value) })} className="mt-1 block w-full accent-[var(--color-ember-500)]" />
            </label>
            <p className="text-[12px] leading-relaxed text-ink-400">Renders on this device into an MP4 (WebM in browsers without H.264 encoding). Free, and nothing is uploaded. Progress is shown while it runs.</p>
          </>
        ) : (
          <>
            <Field label="Describe the motion" htmlFor="clip-prompt" hint={model ? `${draft.prompt.length.toLocaleString()} / ${model.maxPrompt.toLocaleString()}` : undefined}>
              <Textarea id="clip-prompt" rows={4} value={draft.prompt} onChange={(e) => onChange({ prompt: e.target.value })} placeholder="What moves, and how: “the explorer pushes through the vines, camera slowly follows”" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <Field label="Provider" htmlFor="clip-provider">
                <Select
                  id="clip-provider"
                  value={model?.provider ?? ""}
                  disabled={!configured.length}
                  onChange={(e) => {
                    const p = e.target.value as VideoProviderId;
                    onChange({ provider: p, model: videoModelsFor(p)[0].id });
                  }}
                >
                  {!configured.length && <option value="">None configured</option>}
                  {VIDEO_PROVIDER_IDS.map((id) => (
                    <option key={id} value={id} disabled={!configured.includes(id)}>
                      {VIDEO_PROVIDER_NAMES[id]}
                      {configured.includes(id) ? "" : " — not set up"}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Model" htmlFor="clip-model">
                <Select id="clip-model" value={model?.id ?? ""} disabled={!model} onChange={(e) => onChange({ model: e.target.value })}>
                  {model &&
                    videoModelsFor(model.provider).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                </Select>
              </Field>
            </div>
            {model && ai && (
              <>
                <p className="-mt-2 text-[12px] leading-relaxed text-ink-400">
                  {model.hint} <span className="text-ink-500">{model.cost}</span>
                </p>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                  <Field label="Length" htmlFor="clip-adur">
                    <Select id="clip-adur" value={ai.duration} onChange={(e) => onChange({ aiDuration: Number(e.target.value) })}>
                      {model.durations.map((d) => (
                        <option key={d} value={d}>
                          {d} seconds
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Resolution" htmlFor="clip-ares">
                    <Select id="clip-ares" value={ai.resolution} onChange={(e) => onChange({ aiResolution: e.target.value })}>
                      {model.resolutions.map((r) => (
                        <option key={r} value={r}>
                          {r.toLowerCase()}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Shape" htmlFor="clip-aaspect" hint={model.aspects ? undefined : "Follows the start image."}>
                    <Select id="clip-aaspect" value={ai.aspect ?? ""} disabled={!model.aspects} onChange={(e) => onChange({ aspect: e.target.value as VideoAspect })}>
                      {!model.aspects && <option value="">From image</option>}
                      {model.aspects?.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {model.seed && (
                    <Field label="Seed" htmlFor="clip-seed">
                      <Input id="clip-seed" inputMode="numeric" value={draft.seed} onChange={(e) => onChange({ seed: e.target.value.replace(/\D/g, "").slice(0, 10) })} placeholder="Random" />
                    </Field>
                  )}
                </div>
                {model.negative && (
                  <Field label="Avoid" htmlFor="clip-neg">
                    <Input id="clip-neg" value={draft.negative} maxLength={600} onChange={(e) => onChange({ negative: e.target.value })} placeholder="e.g. blur, warping, extra limbs" />
                  </Field>
                )}
                {model.audio && (
                  <label className="flex items-center gap-2 text-[12.5px] text-ink-200">
                    <input type="checkbox" checked={draft.audio} onChange={(e) => onChange({ audio: e.target.checked })} className="size-4 accent-[var(--color-ember-500)]" />
                    Generate sound with the video{rate !== null && model.pricePerSecond(ai.resolution, true) !== model.pricePerSecond(ai.resolution, false) ? " (costs more)" : ""}
                  </label>
                )}
              </>
            )}
            <div className="rounded-lg border border-ink-800 bg-ink-950/40 px-3 py-2 text-[12px] leading-relaxed text-ink-400">
              {model && ai ? (
                estimate !== null ? (
                  <p>
                    <span className="font-medium text-ink-100">Estimated cost: {usd(estimate)}</span> ({ai.duration} s × {usd(rate!)}/s), charged by {VIDEO_PROVIDER_NAMES[model.provider]} from its published price.
                  </p>
                ) : (
                  <p>
                    <span className="font-medium text-ink-100">Price not published by the API.</span> {model.cost}
                  </p>
                )
              ) : (
                <p>Set up fal.ai or Replicate in Settings to use AI video.</p>
              )}
              <p className="mt-1">Providers don&apos;t publish a run time; it depends on their queue. Elapsed time is shown while it runs. The studio keeps checking (up to 20 minutes) and picks the job up again if you reload.</p>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-ink-800 pt-4">
          <Button type="submit" variant="primary" icon={draft.method === "motion" ? <Clapperboard className="size-4" /> : <Sparkles className="size-4" />} disabled={!!blocker}>
            {draft.method === "motion" ? "Render clip · free" : estimate !== null ? `Generate clip · ~${usd(estimate)}` : "Generate clip"}
          </Button>
          {blocker && <span className="text-[11.5px] text-ink-500">{blocker}</span>}
        </div>
      </form>

      <ImagePickerDialog
        open={picking}
        onClose={() => setPicking(false)}
        projectId={projectId}
        title="Choose the start image"
        onPick={(id) => {
          setPicking(false);
          onChange({ imageAssetId: id });
        }}
      />
    </Panel>
  );
}
