"use client";

import { useId } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { STRUCTURES, TONES } from "@/lib/docs";
import { VIDEO_FORMATS, type ScriptDoc, type ScriptSettings } from "@/lib/types";

export function ScriptSettingsPanel({ doc, onChange }: { doc: ScriptDoc; onChange: (fn: (d: ScriptDoc) => ScriptDoc) => void }) {
  const uid = useId();
  const set = (patch: Partial<ScriptSettings>) => onChange((d) => ({ ...d, settings: { ...d.settings, ...patch } }));
  const s = doc.settings;
  const structure = STRUCTURES.find((x) => x.id === doc.structure);

  return (
    <div className="space-y-4">
      <Field label="Topic" htmlFor={`${uid}-topic`} hint="What this video is about. Ideas can fill this in.">
        <Textarea id={`${uid}-topic`} rows={2} className="min-h-0" value={doc.topic} onChange={(e) => onChange((d) => ({ ...d, topic: e.target.value }))} placeholder="e.g. Why the Bronze Age collapsed in a single generation" />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Format" htmlFor={`${uid}-format`}>
          <Select id={`${uid}-format`} value={s.format} onChange={(e) => set({ format: e.target.value })}>
            {VIDEO_FORMATS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Length (min)" htmlFor={`${uid}-dur`}>
          <Input
            id={`${uid}-dur`}
            type="number"
            min={0.25}
            max={180}
            step={0.25}
            value={s.durationMin}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v > 0) set({ durationMin: Math.min(180, v) });
            }}
          />
        </Field>
      </div>

      <Field label="Structure" htmlFor={`${uid}-structure`} hint={structure?.hint}>
        <Select id={`${uid}-structure`} value={doc.structure} onChange={(e) => onChange((d) => ({ ...d, structure: e.target.value }))}>
          {STRUCTURES.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Tone" htmlFor={`${uid}-tone`}>
        <Input id={`${uid}-tone`} list={`${uid}-tones`} value={s.tone} onChange={(e) => set({ tone: e.target.value })} />
        <datalist id={`${uid}-tones`}>
          {TONES.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </Field>

      <Field label="Audience" htmlFor={`${uid}-aud`}>
        <Input id={`${uid}-aud`} value={s.audience} onChange={(e) => set({ audience: e.target.value })} placeholder="e.g. curious adults, history beginners" />
      </Field>

      <Field label="Style notes" htmlFor={`${uid}-style`} hint="Voice, references, words to avoid…">
        <Textarea id={`${uid}-style`} rows={2} className="min-h-0" value={s.style} onChange={(e) => set({ style: e.target.value })} />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Language" htmlFor={`${uid}-lang`}>
          <Input id={`${uid}-lang`} value={s.language} onChange={(e) => set({ language: e.target.value })} />
        </Field>
        <Field label="Pace (wpm)" htmlFor={`${uid}-wpm`}>
          <Input
            id={`${uid}-wpm`}
            type="number"
            min={80}
            max={220}
            step={5}
            value={s.wordsPerMinute}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v > 0) set({ wordsPerMinute: v });
            }}
            onBlur={() => set({ wordsPerMinute: Math.min(220, Math.max(80, s.wordsPerMinute)) })}
          />
        </Field>
      </div>

      <Field label="Notes for the writer" htmlFor={`${uid}-notes`} hint="Sent with Generate script: points to cover, sources you trust, an outline.">
        <Textarea id={`${uid}-notes`} rows={4} value={doc.writerNotes} onChange={(e) => onChange((d) => ({ ...d, writerNotes: e.target.value }))} />
      </Field>

      <label className="flex items-start gap-2.5 text-[13px] text-ink-200">
        <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-ember-500)]" checked={doc.useResearch} onChange={(e) => onChange((d) => ({ ...d, useResearch: e.target.checked }))} />
        <span>
          Include the research brief
          <span className="block text-[12px] text-ink-400">{doc.research.trim() ? "Saved brief will be sent with Generate script." : "No brief saved yet (see the Research tool)."}</span>
        </span>
      </label>
    </div>
  );
}
