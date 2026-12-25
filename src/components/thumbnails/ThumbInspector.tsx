"use client";

import { AlignCenter, AlignLeft, AlignRight, ImageIcon, Scissors } from "lucide-react";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, Field, Input, Meter, Select, Textarea } from "@/components/ui";
import { cx } from "@/lib/format";
import { FONTS, SWATCHES, updateLayer, type ImageLayer, type Layer, type ShapeLayer, type TextLayer, type ThumbnailDoc } from "@/lib/thumbnail/model";
import { CUTOUT_MODEL_MB } from "@/lib/thumbnail/cutout";
import { useThumbnail } from "@/stores/thumbnail";

/* --------------------------------- Field kit --------------------------------- */

const st = () => useThumbnail.getState();

/** Applies a patch to the selected layer as one undo step. */
function commitLayer(id: string, patch: Partial<Layer>) {
  const { doc, commit } = st();
  if (doc) commit(updateLayer(doc, id, patch));
}

/** Live change inside a gesture (slider drag, colour picker, typing). */
function previewLayer(id: string, patch: Partial<Layer>) {
  const { doc, preview } = st();
  if (doc) preview(updateLayer(doc, id, patch));
}

function Range({ label, value, min, max, step, format, onChange }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number, live: boolean) => void }) {
  const live = useRef(false);
  const start = () => {
    if (live.current) return;
    live.current = true;
    st().beginGesture();
  };
  const stop = () => {
    if (!live.current) return;
    live.current = false;
    st().endGesture();
  };
  return (
    <label className="block text-[12.5px] text-ink-300">
      {label}: <span className="font-mono text-ink-100">{format(value)}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={start}
        onPointerUp={stop}
        onPointerCancel={stop}
        onBlur={stop}
        onChange={(e) => onChange(Number(e.target.value), live.current)}
        className="mt-1 block w-full accent-[var(--color-ember-500)]"
      />
    </label>
  );
}

function ColorField({ label, value, onCommit, onLive }: { label: string; value: string; onCommit: (c: string) => void; onLive: (c: string) => void }) {
  const live = useRef(false);
  return (
    <div>
      <div className="mb-1 text-[12.5px] text-ink-300">{label}</div>
      <div className="flex flex-wrap items-center gap-1">
        {SWATCHES.map((c) => (
          <button key={c} type="button" aria-label={`${label}: ${c}`} aria-pressed={value.toLowerCase() === c} onClick={() => onCommit(c)} className={cx("size-6 rounded-md border", value.toLowerCase() === c ? "border-ember-400 ring-2 ring-ember-400/40" : "border-ink-700")} style={{ background: c }} />
        ))}
        <input
          type="color"
          aria-label={`${label}: custom colour`}
          value={value}
          onFocus={() => {
            live.current = true;
            st().beginGesture();
          }}
          onBlur={() => {
            if (!live.current) return;
            live.current = false;
            st().endGesture();
          }}
          onChange={(e) => (live.current ? onLive(e.target.value) : onCommit(e.target.value))}
          className="h-6 w-8 cursor-pointer rounded border border-ink-700 bg-transparent"
        />
      </div>
    </div>
  );
}

function NumberBox({ id, label, value, onCommit }: { id: string; label: string; value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    setDraft(null);
    if (Number.isFinite(v)) onCommit(Math.round(v));
  };
  return (
    <Field label={label} htmlFor={id}>
      <Input id={id} inputMode="numeric" value={draft ?? String(Math.round(value))} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} className="h-8 text-[12.5px]" />
    </Field>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-ink-800 pt-3 first:border-0 first:pt-0">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">{title}</h3>
      {children}
    </section>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const px = (v: number) => `${Math.round(v)} px`;

/* --------------------------------- Inspector --------------------------------- */

export interface CutoutState {
  running: boolean;
  phase: string;
  fraction: number | null;
}

export function ThumbInspector({
  doc,
  textRef,
  onChangeImage,
  onRemoveBackground,
  cutout,
}: {
  doc: ThumbnailDoc;
  textRef: RefObject<HTMLTextAreaElement | null>;
  onChangeImage: (layerId: string) => void;
  onRemoveBackground: (layer: ImageLayer) => void;
  cutout: CutoutState;
}) {
  const selection = useThumbnail((s) => s.selection);
  const layer = doc.layers.find((l) => l.id === selection);
  if (!layer) return <BackgroundInspector doc={doc} />;
  const id = layer.id;
  return (
    <div className="space-y-4" key={id}>
      <Section title="Layer">
        <Field label="Name" htmlFor={`ti-${id}-name`}>
          <Input id={`ti-${id}-name`} defaultValue={layer.name} onBlur={(e) => e.target.value.trim() && e.target.value !== layer.name && commitLayer(id, { name: e.target.value.trim().slice(0, 80) })} className="h-8 text-[12.5px]" />
        </Field>
        <div className="grid grid-cols-4 gap-2">
          <NumberBox id={`ti-${id}-x`} label="X" value={layer.x} onCommit={(v) => commitLayer(id, { x: v })} />
          <NumberBox id={`ti-${id}-y`} label="Y" value={layer.y} onCommit={(v) => commitLayer(id, { y: v })} />
          <NumberBox id={`ti-${id}-w`} label="Width" value={layer.w} onCommit={(v) => commitLayer(id, { w: Math.max(16, v) })} />
          {layer.type !== "text" ? <NumberBox id={`ti-${id}-h`} label="Height" value={layer.h} onCommit={(v) => commitLayer(id, { h: Math.max(16, v) })} /> : <div />}
        </div>
        <Range label="Rotation" value={layer.rotation} min={-45} max={45} step={1} format={(v) => `${v}°`} onChange={(v, live) => (live ? previewLayer : commitLayer)(id, { rotation: v })} />
        <Range label="Opacity" value={layer.opacity} min={0} max={1} step={0.05} format={pct} onChange={(v, live) => (live ? previewLayer : commitLayer)(id, { opacity: v })} />
        <Range label="Shadow" value={layer.shadow} min={0} max={1} step={0.05} format={pct} onChange={(v, live) => (live ? previewLayer : commitLayer)(id, { shadow: v })} />
      </Section>
      {layer.type === "text" && <TextFields layer={layer} textRef={textRef} />}
      {layer.type === "image" && <ImageFields layer={layer} onChangeImage={onChangeImage} onRemoveBackground={onRemoveBackground} cutout={cutout} />}
      {layer.type === "shape" && <ShapeFields layer={layer} />}
    </div>
  );
}

function TextFields({ layer, textRef }: { layer: TextLayer; textRef: RefObject<HTMLTextAreaElement | null> }) {
  const id = layer.id;
  const editing = useRef(false);
  return (
    <Section title="Text">
      <Field label="Text" htmlFor={`ti-${id}-text`} hint="Wrap words in *asterisks* to colour them with the accent.">
        <Textarea
          ref={textRef}
          id={`ti-${id}-text`}
          rows={3}
          value={layer.text}
          onFocus={() => {
            editing.current = true;
            st().beginGesture();
          }}
          onBlur={() => {
            if (!editing.current) return;
            editing.current = false;
            st().endGesture();
          }}
          onChange={(e) => (editing.current ? previewLayer : commitLayer)(id, { text: e.target.value.slice(0, 300) })}
          className="text-[13px]"
        />
      </Field>
      <Field label="Font" htmlFor={`ti-${id}-font`}>
        <Select id={`ti-${id}-font`} value={layer.font} onChange={(e) => commitLayer(id, { font: e.target.value as TextLayer["font"] })} className="h-8 text-[12.5px]">
          {FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </Select>
      </Field>
      <Range label="Size" value={layer.size} min={24} max={320} step={2} format={px} onChange={(v, live) => (live ? previewLayer : commitLayer)(id, { size: v })} />
      <Range label="Line spacing" value={layer.lineHeight} min={0.8} max={1.6} step={0.02} format={(v) => v.toFixed(2)} onChange={(v, live) => (live ? previewLayer : commitLayer)(id, { lineHeight: v })} />
      <div className="flex items-center gap-3">
        <div className="flex gap-1" role="group" aria-label="Alignment">
          {(
            [
              ["left", AlignLeft],
              ["center", AlignCenter],
              ["right", AlignRight],
            ] as const
          ).map(([a, Icon]) => (
            <button key={a} type="button" aria-label={`Align ${a}`} aria-pressed={layer.align === a} onClick={() => commitLayer(id, { align: a })} className={cx("rounded-md border p-1.5", layer.align === a ? "border-ember-400 text-ink-50" : "border-ink-700 text-ink-400")}>
              <Icon className="size-3.5" />
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-[12.5px] text-ink-200">
          <input type="checkbox" checked={layer.uppercase} onChange={(e) => commitLayer(id, { uppercase: e.target.checked })} className="size-4 accent-[var(--color-ember-500)]" />
          Capitals
        </label>
      </div>
      <ColorField label="Colour" value={layer.color} onCommit={(c) => commitLayer(id, { color: c })} onLive={(c) => previewLayer(id, { color: c })} />
      <ColorField label="Accent" value={layer.accent} onCommit={(c) => commitLayer(id, { accent: c })} onLive={(c) => previewLayer(id, { accent: c })} />
      <Range label="Outline" value={layer.stroke} min={0} max={24} step={1} format={px} onChange={(v, live) => (live ? previewLayer : commitLayer)(id, { stroke: v })} />
      {layer.stroke > 0 && <ColorField label="Outline colour" value={layer.strokeColor} onCommit={(c) => commitLayer(id, { strokeColor: c })} onLive={(c) => previewLayer(id, { strokeColor: c })} />}
      <label className="flex items-center gap-2 text-[12.5px] text-ink-200">
        <input type="checkbox" checked={layer.box} onChange={(e) => commitLayer(id, { box: e.target.checked })} className="size-4 accent-[var(--color-ember-500)]" />
        Background box
      </label>
      {layer.box && (
        <>
          <ColorField label="Box colour" value={layer.boxColor} onCommit={(c) => commitLayer(id, { boxColor: c })} onLive={(c) => previewLayer(id, { boxColor: c })} />
          <Range label="Box opacity" value={layer.boxOpacity} min={0} max={1} step={0.05} format={pct} onChange={(v, live) => (live ? previewLayer : commitLayer)(id, { boxOpacity: v })} />
        </>
      )}
    </Section>
  );
}

function ImageFields({ layer, onChangeImage, onRemoveBackground, cutout }: { layer: ImageLayer; onChangeImage: (id: string) => void; onRemoveBackground: (l: ImageLayer) => void; cutout: CutoutState }) {
  const id = layer.id;
  const set = (patch: Partial<ImageLayer>, live: boolean) => (live ? previewLayer : commitLayer)(id, patch);
  return (
    <>
      <Section title="Image">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={<ImageIcon className="size-3.5" />} onClick={() => onChangeImage(id)}>
            {layer.assetId ? "Change image" : "Choose image"}
          </Button>
          <Button size="sm" variant="secondary" icon={<Scissors className="size-3.5" />} onClick={() => onRemoveBackground(layer)} disabled={!layer.assetId || cutout.running} loading={cutout.running}>
            Remove background
          </Button>
        </div>
        {cutout.running ? (
          <div className="space-y-1">
            <p className="text-[12px] text-ink-300">{cutout.phase}</p>
            {cutout.fraction !== null && <Meter value={cutout.fraction} label="Model download" />}
          </div>
        ) : (
          <p className="text-[11.5px] leading-snug text-ink-500">Background removal runs on this device and works best on people. The first time, it downloads a {CUTOUT_MODEL_MB} MB model from Hugging Face. The result is saved as a new image; the original is kept.</p>
        )}
        <Field label="Framing" htmlFor={`ti-${id}-fit`}>
          <Select id={`ti-${id}-fit`} value={layer.fit} onChange={(e) => commitLayer(id, { fit: e.target.value as ImageLayer["fit"] })} className="h-8 text-[12.5px]">
            <option value="cover">Fill the box (crop)</option>
            <option value="contain">Fit inside the box</option>
          </Select>
        </Field>
        <Range label="Zoom" value={layer.zoom} min={1} max={4} step={0.02} format={(v) => `${v.toFixed(2)}×`} onChange={(v, live) => set({ zoom: v }, live)} />
        <Range label="Horizontal position" value={layer.focusX} min={0} max={1} step={0.01} format={pct} onChange={(v, live) => set({ focusX: v }, live)} />
        <Range label="Vertical position" value={layer.focusY} min={0} max={1} step={0.01} format={pct} onChange={(v, live) => set({ focusY: v }, live)} />
        <label className="flex items-center gap-2 text-[12.5px] text-ink-200">
          <input type="checkbox" checked={layer.flip} onChange={(e) => commitLayer(id, { flip: e.target.checked })} className="size-4 accent-[var(--color-ember-500)]" />
          Mirror
        </label>
      </Section>
      <Section title="Adjust">
        <Range label="Brightness" value={layer.brightness} min={0.3} max={1.8} step={0.02} format={pct} onChange={(v, live) => set({ brightness: v }, live)} />
        <Range label="Contrast" value={layer.contrast} min={0.5} max={1.8} step={0.02} format={pct} onChange={(v, live) => set({ contrast: v }, live)} />
        <Range label="Saturation" value={layer.saturation} min={0} max={2} step={0.02} format={pct} onChange={(v, live) => set({ saturation: v }, live)} />
        <Range label="Blur" value={layer.blur} min={0} max={20} step={0.5} format={px} onChange={(v, live) => set({ blur: v }, live)} />
        <Range label="Corner radius" value={layer.radius} min={0} max={200} step={2} format={px} onChange={(v, live) => set({ radius: v }, live)} />
        <Range label="Border" value={layer.stroke} min={0} max={40} step={1} format={px} onChange={(v, live) => set({ stroke: v }, live)} />
        {layer.stroke > 0 && <ColorField label="Border colour" value={layer.strokeColor} onCommit={(c) => commitLayer(id, { strokeColor: c })} onLive={(c) => previewLayer(id, { strokeColor: c })} />}
      </Section>
    </>
  );
}

function ShapeFields({ layer }: { layer: ShapeLayer }) {
  const id = layer.id;
  const set = (patch: Partial<ShapeLayer>, live: boolean) => (live ? previewLayer : commitLayer)(id, patch);
  return (
    <Section title="Shape">
      <Field label="Shape" htmlFor={`ti-${id}-shape`}>
        <Select id={`ti-${id}-shape`} value={layer.shape} onChange={(e) => commitLayer(id, { shape: e.target.value as ShapeLayer["shape"] })} className="h-8 text-[12.5px]">
          <option value="rect">Box</option>
          <option value="ellipse">Circle</option>
          <option value="arrow">Arrow</option>
        </Select>
      </Field>
      <ColorField label="Fill" value={layer.fill} onCommit={(c) => commitLayer(id, { fill: c })} onLive={(c) => previewLayer(id, { fill: c })} />
      <Range label="Fill opacity" value={layer.fillOpacity} min={0} max={1} step={0.05} format={pct} onChange={(v, live) => set({ fillOpacity: v }, live)} />
      <Range label="Outline" value={layer.stroke} min={0} max={40} step={1} format={px} onChange={(v, live) => set({ stroke: v }, live)} />
      {layer.stroke > 0 && <ColorField label="Outline colour" value={layer.strokeColor} onCommit={(c) => commitLayer(id, { strokeColor: c })} onLive={(c) => previewLayer(id, { strokeColor: c })} />}
      {layer.shape === "rect" && <Range label="Corner radius" value={layer.radius} min={0} max={200} step={2} format={px} onChange={(v, live) => set({ radius: v }, live)} />}
    </Section>
  );
}

function BackgroundInspector({ doc }: { doc: ThumbnailDoc }) {
  const bg = doc.background;
  const commitBg = (patch: Partial<ThumbnailDoc["background"]>) => {
    const s = st();
    if (s.doc) s.commit({ ...s.doc, background: { ...s.doc.background, ...patch } });
  };
  const previewBg = (patch: Partial<ThumbnailDoc["background"]>) => {
    const s = st();
    if (s.doc) s.preview({ ...s.doc, background: { ...s.doc.background, ...patch } });
  };
  return (
    <div className="space-y-4">
      <p className="text-[12.5px] text-ink-400">Select a layer on the canvas or in the list to change it. With nothing selected, these settings change the background.</p>
      <Section title="Background">
        <Field label="Fill" htmlFor="ti-bg-kind">
          <Select id="ti-bg-kind" value={bg.kind} onChange={(e) => commitBg({ kind: e.target.value as "solid" | "gradient" })} className="h-8 text-[12.5px]">
            <option value="solid">Solid colour</option>
            <option value="gradient">Gradient</option>
          </Select>
        </Field>
        <ColorField label={bg.kind === "gradient" ? "From" : "Colour"} value={bg.color} onCommit={(c) => commitBg({ color: c })} onLive={(c) => previewBg({ color: c })} />
        {bg.kind === "gradient" && (
          <>
            <ColorField label="To" value={bg.color2} onCommit={(c) => commitBg({ color2: c })} onLive={(c) => previewBg({ color2: c })} />
            <Range label="Direction" value={bg.angle} min={0} max={360} step={5} format={(v) => `${v}°`} onChange={(v, live) => (live ? previewBg : commitBg)({ angle: v })} />
          </>
        )}
      </Section>
    </div>
  );
}
