"use client";

import { Dices, ImagePlus, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { Button, Field, Input, Panel, Select, Textarea } from "@/components/ui";
import { cx } from "@/lib/format";
import { ASPECT_LABELS, ASPECTS, finalPrompt, IMAGE_PROVIDER_IDS, IMAGE_PROVIDER_NAMES, imageModel, modelsFor, type ImageAspect, type ImageModel, type ImageProviderId, type ImageQuality } from "@/lib/images/protocol";
import { combinedAvoid, STYLE_PRESETS, stylePreset, styledPrompt } from "@/lib/images/styles";
import { AssetImage, ImagePickerDialog } from "./shared";

export interface Draft {
  provider: ImageProviderId | null;
  model: string;
  prompt: string;
  style: string;
  negative: string;
  aspect: ImageAspect;
  count: number;
  /** Text field: empty means random. */
  seed: string;
  quality: ImageQuality;
  inputAssetIds: string[];
  strength: number;
  sceneId: string | null;
}

/** The provider and model the form will actually use, given what the server has configured. */
export function effectiveModel(draft: Draft, configured: ImageProviderId[]): ImageModel | null {
  const provider = draft.provider && configured.includes(draft.provider) ? draft.provider : (configured[0] ?? null);
  if (!provider) return null;
  const m = imageModel(draft.model);
  return m && m.provider === provider ? m : modelsFor(provider)[0];
}

export function inputLabel(model: ImageModel): string {
  if (model.imageRequired) return "Image to edit (required)";
  if (model.strength) return "Start from an image (optional)";
  if (model.provider === "openai") return `Reference images (optional, up to ${model.imageInputs})`;
  return "Style image (optional)";
}

export function GenerateForm({
  draft,
  onChange,
  configured,
  projectId,
  sceneOptions,
  onPickScene,
  onGenerate,
}: {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
  configured: ImageProviderId[];
  projectId: string;
  sceneOptions: { id: string; label: string }[];
  onPickScene: (sceneId: string) => void;
  onGenerate: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const model = effectiveModel(draft, configured);
  const preset = stylePreset(draft.style);
  const sent = finalPrompt(styledPrompt(draft.prompt, draft.style), combinedAvoid(draft.style, draft.negative));
  const tooLong = !!model && sent.length > model.maxPrompt;
  const inputs = model ? draft.inputAssetIds.slice(0, model.imageInputs) : [];
  const missingInput = !!model?.imageRequired && inputs.length === 0;
  const canGenerate = !!model && !!draft.prompt.trim() && !tooLong && !missingInput;

  return (
    <Panel className="p-4">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (canGenerate) onGenerate();
        }}
      >
        <Field label="Prompt" htmlFor="img-prompt" hint={model ? `${sent.length.toLocaleString()} / ${model.maxPrompt.toLocaleString()} characters sent` : undefined}>
          <Textarea
            id="img-prompt"
            rows={5}
            value={draft.prompt}
            onChange={(e) => onChange({ prompt: e.target.value, sceneId: draft.sceneId })}
            placeholder="Describe the image: subject, setting, mood, lighting, camera angle…"
            aria-invalid={tooLong || undefined}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && canGenerate) onGenerate();
            }}
          />
        </Field>
        {tooLong && <p className="-mt-2 text-[12px] text-rose-400">Too long for {model?.label}. Shorten the prompt or the avoid-list.</p>}

        {sceneOptions.length > 0 && (
          <Field label="Start from a storyboard scene" htmlFor="img-scene">
            <Select id="img-scene" value={draft.sceneId ?? ""} onChange={(e) => (e.target.value ? onPickScene(e.target.value) : onChange({ sceneId: null }))}>
              <option value="">Not linked to a scene</option>
              {sceneOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <Field label="Style" htmlFor="img-style" hint={preset.prompt ? preset.prompt.slice(0, 70) + (preset.prompt.length > 70 ? "…" : "") : "Only your prompt is sent."}>
            <Select id="img-style" value={draft.style} onChange={(e) => onChange({ style: e.target.value })}>
              {STYLE_PRESETS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Shape" htmlFor="img-aspect" hint={model && !model.aspects ? "This model makes one fixed size." : undefined}>
            <Select id="img-aspect" value={draft.aspect} disabled={!!model && !model.aspects} onChange={(e) => onChange({ aspect: e.target.value as ImageAspect })}>
              {ASPECTS.map((a) => (
                <option key={a} value={a}>
                  {ASPECT_LABELS[a]}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field label="Avoid" htmlFor="img-neg" hint="None of these models has a separate negative prompt, so this is added to the prompt as “Avoid: …”.">
          <Input id="img-neg" value={draft.negative} onChange={(e) => onChange({ negative: e.target.value })} placeholder="e.g. text, watermark, extra fingers" maxLength={600} />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <Field label="Provider" htmlFor="img-provider">
            <Select
              id="img-provider"
              value={model?.provider ?? ""}
              disabled={!configured.length}
              onChange={(e) => {
                const p = e.target.value as ImageProviderId;
                onChange({ provider: p, model: modelsFor(p)[0].id });
              }}
            >
              {!configured.length && <option value="">None configured</option>}
              {IMAGE_PROVIDER_IDS.map((id) => (
                <option key={id} value={id} disabled={!configured.includes(id)}>
                  {IMAGE_PROVIDER_NAMES[id]}
                  {configured.includes(id) ? "" : " — not set up"}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Model" htmlFor="img-model">
            <Select id="img-model" value={model?.id ?? ""} disabled={!model} onChange={(e) => onChange({ model: e.target.value })}>
              {model &&
                modelsFor(model.provider).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
            </Select>
          </Field>
        </div>
        {model && (
          <p className="-mt-2 text-[12px] leading-relaxed text-ink-400">
            {model.hint} <span className="text-ink-500">{model.cost}</span>
          </p>
        )}

        <div className="flex flex-wrap items-end gap-4">
          <div>
            <span className="mb-1.5 block text-[12.5px] font-medium text-ink-200">Images</span>
            <div className="flex gap-1" role="radiogroup" aria-label="Number of images">
              {[1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={draft.count === n}
                  onClick={() => onChange({ count: n })}
                  className={cx("size-9 rounded-lg border text-[13px] font-medium", draft.count === n ? "border-ember-500 bg-ember-500/15 text-ember-300" : "border-ink-700 text-ink-300 hover:border-ink-500")}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          {model?.quality && (
            <Field label="Quality" htmlFor="img-quality">
              <Select id="img-quality" value={draft.quality} onChange={(e) => onChange({ quality: e.target.value as ImageQuality })} className="w-auto">
                <option value="low">Low · cheapest</option>
                <option value="medium">Medium</option>
                <option value="high">High · most expensive</option>
              </Select>
            </Field>
          )}
          {model?.seed && (
            <Field label="Seed" htmlFor="img-seed">
              <div className="flex gap-1">
                <Input id="img-seed" inputMode="numeric" value={draft.seed} onChange={(e) => onChange({ seed: e.target.value.replace(/\D/g, "").slice(0, 10) })} placeholder="Random" className="w-28" />
                <button type="button" title="New random seed" aria-label="New random seed" onClick={() => onChange({ seed: String(Math.floor(Math.random() * 2_000_000_000)) })} className="flex size-9 items-center justify-center rounded-lg border border-ink-700 text-ink-300 hover:border-ink-500">
                  <Dices className="size-4" />
                </button>
              </div>
            </Field>
          )}
        </div>

        {model && model.imageInputs > 0 && (
          <div>
            <span className="mb-1.5 block text-[12.5px] font-medium text-ink-200">{inputLabel(model)}</span>
            <div className="flex flex-wrap gap-2">
              {inputs.map((id) => (
                <div key={id} className="relative">
                  <AssetImage assetId={id} alt="Input image" className="size-16 rounded-lg" />
                  <button type="button" aria-label="Remove input image" onClick={() => onChange({ inputAssetIds: draft.inputAssetIds.filter((x) => x !== id) })} className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-ink-700 text-ink-100 hover:bg-rose-500">
                    <X className="size-3" />
                  </button>
                </div>
              ))}
              {inputs.length < model.imageInputs && (
                <button type="button" onClick={() => setPicking(true)} className="flex size-16 flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed border-ink-600 text-[10.5px] text-ink-400 hover:border-ember-500 hover:text-ink-100">
                  <ImagePlus className="size-4" /> Add
                </button>
              )}
            </div>
            {draft.inputAssetIds.length > inputs.length && <p className="mt-1 text-[11.5px] text-amber-400">{model.label} uses only the first {model.imageInputs}.</p>}
            {missingInput && <p className="mt-1 text-[11.5px] text-amber-400">Add the image this model should edit.</p>}
            {model.strength && inputs.length > 0 && (
              <label className="mt-3 block text-[12.5px] text-ink-300">
                How much to change it: <span className="font-mono">{Math.round(draft.strength * 100)}%</span>
                <input type="range" min={0.1} max={1} step={0.05} value={draft.strength} onChange={(e) => onChange({ strength: Number(e.target.value) })} className="mt-1 block w-full accent-[var(--color-ember-500)]" />
              </label>
            )}
          </div>
        )}

        <details className="rounded-lg border border-ink-800 bg-ink-950/40 px-3 py-2 text-[12px] text-ink-400">
          <summary className="cursor-pointer select-none text-ink-300">Exact text sent to the model</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed text-ink-300">{sent || "—"}</pre>
        </details>

        <div className="flex flex-wrap items-center gap-3 border-t border-ink-800 pt-4">
          <Button type="submit" variant="primary" icon={<Sparkles className="size-4" />} disabled={!canGenerate}>
            Generate {draft.count > 1 ? `${draft.count} images` : "image"}
          </Button>
          <span className="text-[11.5px] text-ink-500">{model ? `${IMAGE_PROVIDER_NAMES[model.provider]} · billed by the provider` : "Set up a provider to generate"} · Ctrl+Enter</span>
        </div>
      </form>

      <ImagePickerDialog
        open={picking}
        onClose={() => setPicking(false)}
        projectId={projectId}
        title={model ? inputLabel(model) : "Choose an image"}
        onPick={(id) => {
          setPicking(false);
          if (!draft.inputAssetIds.includes(id)) onChange({ inputAssetIds: [...draft.inputAssetIds.slice(0, (model?.imageInputs ?? 1) - 1), id] });
        }}
      />
    </Panel>
  );
}
