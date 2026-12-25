"use client";

import { useState, type ReactNode } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { cx } from "@/lib/format";
import { MOTION_MOVES } from "@/lib/video/motion";
import {
  clipEnd,
  FILTERS,
  moveClip,
  TEXT_COLORS,
  TEXT_STYLES,
  TRANSITIONS,
  trimClip,
  updateClip,
  updateTrack,
  type Clip,
  type ClipMotion,
  type FilterId,
  type TextStyle,
  type TimelineDoc,
  type TransitionKind,
} from "@/lib/editor/model";
import { useEditor } from "@/stores/editor";
import { clipLabel, isMissing, sourceLength, useGestureRange, type MediaInfo } from "./shared";

/** A number input that commits on Enter or blur. */
function NumberField({ id, label, value, onCommit, min = 0, max, step = 0.1, suffix = "s" }: { id: string; label: string; value: number; onCommit: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(Math.round(value * 100) / 100);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    setDraft(null);
    if (Number.isFinite(v)) onCommit(Math.max(min, max !== undefined ? Math.min(max, v) : v));
  };
  return (
    <Field label={`${label}${suffix ? ` (${suffix})` : ""}`} htmlFor={id}>
      <Input
        id={id}
        inputMode="decimal"
        value={shown}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setDraft(null);
        }}
        step={step}
      />
    </Field>
  );
}

/** A slider whose drag is one undo step. */
function Range({ label, value, min, max, step, format, apply }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; apply: (v: number, live: boolean) => void }) {
  const { beginGesture, endGesture } = useEditor.getState();
  const { dragging, handlers } = useGestureRange(beginGesture, endGesture);
  return (
    <label className="block text-[12.5px] text-ink-300">
      {label}: <span className="font-mono text-ink-100">{format(value)}</span>
      <input type="range" min={min} max={max} step={step} value={value} {...handlers} onChange={(e) => apply(Number(e.target.value), dragging.current)} className="mt-1 block w-full accent-[var(--color-ember-500)]" />
    </label>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-3 border-t border-ink-800 pt-3 first:border-t-0 first:pt-0">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">{title}</h3>
      {children}
    </div>
  );
}

export function Inspector({ info }: { info: MediaInfo }) {
  const doc = useEditor((s) => s.doc)!;
  const selection = useEditor((s) => s.selection);
  const clip = selection.length === 1 ? doc.clips.find((c) => c.id === selection[0]) : undefined;

  if (!clip) {
    return (
      <div className="space-y-3 text-[12.5px] text-ink-400">
        {selection.length > 1 ? <p>{selection.length} clips selected. Delete, duplicate or nudge them together (Alt + ← / →).</p> : <p>Select a clip on the timeline to change it.</p>}
        <TrackVolumes doc={doc} />
      </div>
    );
  }
  return <ClipInspector key={clip.id} clip={clip} info={info} />;
}

function TrackVolumes({ doc }: { doc: TimelineDoc }) {
  const { commit, preview } = useEditor.getState();
  const audio = doc.tracks.filter((t) => t.kind === "audio" || t.kind === "visual");
  if (!audio.length) return null;
  return (
    <Section title="Track volume">
      {audio.map((t) => (
        <Range key={t.id} label={t.name} value={t.volume} min={0} max={2} step={0.05} format={pct} apply={(v, live) => (live ? preview : commit)(updateTrack(useEditor.getState().doc!, t.id, { volume: v }))} />
      ))}
    </Section>
  );
}

function ClipInspector({ clip, info }: { clip: Clip; info: MediaInfo }) {
  const { commit, preview } = useEditor.getState();
  const cur = () => useEditor.getState().doc!;
  const set = (patch: Partial<Clip>, live = false) => (live ? preview : commit)(updateClip(cur(), clip.id, patch));
  const srcLen = sourceLength(clip, info);
  const missing = isMissing(clip, info);
  const idp = `insp-${clip.id}`;

  return (
    <div className="space-y-4">
      <div>
        <p className="truncate text-[13px] font-medium text-ink-100" title={clipLabel(clip, info)}>
          {clipLabel(clip, info)}
        </p>
        <p className="text-[11.5px] text-ink-500">
          {clip.type === "visual" ? (clip.media === "video" ? "Video clip" : "Image") : clip.type === "audio" ? (clip.source.kind === "take" ? "Narration (Voice Studio)" : "Audio") : "Text"}
          {srcLen !== null && ` · source ${srcLen.toFixed(1)} s`}
        </p>
        {missing && <p className="mt-1 text-[12px] text-rose-400">The media for this clip is no longer in this browser. The preview shows “Missing media” here, and the export leaves it out.</p>}
      </div>

      <Section title="Timing">
        <div className="grid grid-cols-2 gap-2">
          <NumberField id={`${idp}-start`} label="Start" value={clip.start} onCommit={(v) => commit(moveClip(cur(), clip.id, v))} />
          <NumberField id={`${idp}-dur`} label="Length" value={clip.duration} min={0.1} onCommit={(v) => commit(trimClip(cur(), clip.id, "end", clip.start + v, srcLen))} />
          {(clip.type === "audio" || (clip.type === "visual" && clip.media === "video")) && (
            <NumberField id={`${idp}-in`} label="Starts from source at" value={clip.in} max={srcLen !== null ? Math.max(0, srcLen - 0.1) : undefined} onCommit={(v) => set({ in: v } as Partial<Clip>)} />
          )}
          <p className="col-span-2 text-[11.5px] text-ink-500">
            Ends at {clipEnd(clip).toFixed(2)} s.
            {clip.type === "visual" && clip.media === "video" && srcLen !== null && clip.in + clip.duration > srcLen + 0.05 ? ` Holds the last frame for ${(clip.in + clip.duration - srcLen).toFixed(1)} s past the end of the video.` : ""}
          </p>
        </div>
      </Section>

      {clip.type === "visual" && (
        <>
          <Section title="Picture">
            <Field label="Framing" htmlFor={`${idp}-fit`}>
              <Select id={`${idp}-fit`} value={clip.fit} onChange={(e) => set({ fit: e.target.value as "cover" | "contain" })}>
                <option value="cover">Fill the frame (crop)</option>
                <option value="contain">Fit inside (bars)</option>
              </Select>
            </Field>
            {clip.media === "image" && (
              <>
                <Field label="Camera move" htmlFor={`${idp}-motion`}>
                  <Select id={`${idp}-motion`} value={clip.motion ?? ""} onChange={(e) => set({ motion: (e.target.value || null) as ClipMotion | null })}>
                    <option value="">None (still)</option>
                    {MOTION_MOVES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                {clip.motion && <Range label="Movement" value={clip.intensity} min={0.05} max={0.35} step={0.01} format={(v) => (v <= 0.1 ? "subtle" : v <= 0.2 ? "medium" : "strong")} apply={(v, live) => set({ intensity: v }, live)} />}
              </>
            )}
            <Field label="Look" htmlFor={`${idp}-filter`}>
              <Select id={`${idp}-filter`} value={clip.filter} onChange={(e) => set({ filter: e.target.value as FilterId })}>
                {FILTERS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Range label="Opacity" value={clip.opacity} min={0} max={1} step={0.05} format={pct} apply={(v, live) => set({ opacity: v }, live)} />
          </Section>
          <Section title="Transitions">
            <div className="grid grid-cols-2 gap-2">
              <Field label="In" htmlFor={`${idp}-tr`}>
                <Select id={`${idp}-tr`} value={clip.transition.kind} onChange={(e) => set({ transition: { ...clip.transition, kind: e.target.value as TransitionKind } })}>
                  {TRANSITIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <NumberField id={`${idp}-trd`} label="Length" value={clip.transition.duration} min={0.1} max={3} onCommit={(v) => set({ transition: { ...clip.transition, duration: v } })} />
              <NumberField id={`${idp}-fo`} label="Fade out" value={clip.fadeOut} max={5} onCommit={(v) => set({ fadeOut: v })} />
            </div>
            {(clip.transition.kind === "crossfade" || clip.transition.kind === "slide") && <p className="text-[11.5px] text-ink-500">Blends with the clip that ends where this one starts on the same track.</p>}
          </Section>
          {clip.media === "video" && (
            <Section title="Sound">
              <Range label="Clip volume" value={clip.volume} min={0} max={2} step={0.05} format={(v) => (v === 0 ? "muted" : pct(v))} apply={(v, live) => set({ volume: v }, live)} />
            </Section>
          )}
        </>
      )}

      {clip.type === "audio" && (
        <Section title="Sound">
          <Range label="Volume" value={clip.volume} min={0} max={2} step={0.05} format={(v) => (v === 0 ? "muted" : pct(v))} apply={(v, live) => set({ volume: v }, live)} />
          <div className="grid grid-cols-2 gap-2">
            <NumberField id={`${idp}-fi`} label="Fade in" value={clip.fadeIn} max={10} onCommit={(v) => set({ fadeIn: v })} />
            <NumberField id={`${idp}-fo2`} label="Fade out" value={clip.fadeOut} max={10} onCommit={(v) => set({ fadeOut: v })} />
          </div>
        </Section>
      )}

      {clip.type === "text" && (
        <Section title="Text">
          <Field label="Text" htmlFor={`${idp}-text`}>
            <TextDraft id={`${idp}-text`} value={clip.text} onCommit={(text) => set({ text })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Style" htmlFor={`${idp}-style`}>
              <Select id={`${idp}-style`} value={clip.style} onChange={(e) => set({ style: e.target.value as TextStyle })}>
                {TEXT_STYLES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Range label="Size" value={clip.size} min={0.5} max={2} step={0.05} format={pct} apply={(v, live) => set({ size: v }, live)} />
          </div>
          <div role="radiogroup" aria-label="Text colour" className="flex gap-1.5">
            {TEXT_COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={clip.color === c} aria-label={`Colour ${c}`} onClick={() => set({ color: c })} className={cx("size-7 rounded-full border-2", clip.color === c ? "border-ember-400" : "border-ink-700")} style={{ background: c }} />
            ))}
          </div>
          {clip.style === "caption" && (
            <label className="flex items-start gap-2 text-[12.5px] text-ink-200">
              <input type="checkbox" checked={clip.highlight} onChange={(e) => set({ highlight: e.target.checked })} className="mt-0.5 size-4 accent-[var(--color-ember-500)]" />
              <span>
                Highlight the word being spoken
                <span className="block text-[11.5px] text-ink-500">Word timing is estimated from the length of each word, not measured from the audio.</span>
              </span>
            </label>
          )}
        </Section>
      )}
    </div>
  );
}

function TextDraft({ id, value, onCommit }: { id: string; value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Textarea
      id={id}
      rows={3}
      maxLength={2000}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
    />
  );
}
