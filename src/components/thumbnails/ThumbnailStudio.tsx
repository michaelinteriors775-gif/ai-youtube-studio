"use client";

import { ArrowDown, ArrowUp, ArrowRight, Circle, Copy, Eye, EyeOff, Film, Image as ImageIcon, LayoutTemplate, Lock, Redo2, Square, Trash2, Type, Undo2, Unlock, Upload } from "lucide-react";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { ImagePickerDialog } from "@/components/images/shared";
import { BackToProject, ProjectScoped } from "@/components/projects/ProjectScoped";
import { Button, Dialog, IconButton, Page, Panel } from "@/components/ui";
import { normalizeScript, normalizeStoryboard } from "@/lib/docs";
import { cx } from "@/lib/format";
import { removeBackground } from "@/lib/thumbnail/cutout";
import {
  addLayer,
  duplicateLayer,
  emptyThumbnail,
  imageLayer,
  imageRefs,
  normalizeThumbnail,
  removeLayers,
  reorderLayer,
  shapeLayer,
  TEMPLATES,
  textLayer,
  THUMB_H,
  THUMB_W,
  updateLayer,
  type FontId,
  type ImageLayer,
  type Layer,
  type TemplateInput,
  type ThumbnailDoc,
} from "@/lib/thumbnail/model";
import { loadFonts, readFonts } from "@/lib/thumbnail/render";
import type { Asset, Project } from "@/lib/types";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { useAssets } from "@/stores/assets";
import type { SaveState } from "@/stores/editor";
import { useProjects } from "@/stores/projects";
import { useThumbnail } from "@/stores/thumbnail";
import { toast } from "@/stores/toasts";
import { FrameGrab } from "./FrameGrab";
import { useThumbImages } from "./images";
import { Stage, ThumbPreview } from "./Stage";
import { ThumbExport } from "./ThumbExport";
import { ThumbInspector, type CutoutState } from "./ThumbInspector";

export function ThumbnailEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectScoped id={id} backHref="/thumbnails" backLabel="Choose another project">
      {(project) => <ThumbnailShell key={project.id} project={project} />}
    </ProjectScoped>
  );
}

const SAVE_LABEL: Record<SaveState, string> = { saved: "Saved", pending: "Unsaved changes", saving: "Saving…", error: "Couldn't save — check browser storage" };

/** Title and pictures that templates start from. */
function templateInput(project: Project, assets: Asset[]): TemplateInput {
  const ids = new Set(assets.filter((a) => a.kind === "image").map((a) => a.id));
  const pics = normalizeStoryboard(project.storyboard)
    .scenes.map((s) => s.imageAssetId)
    .filter((x): x is string => !!x && ids.has(x));
  const fallback = assets.find((a) => a.kind === "image" && a.projectId === project.id)?.id ?? null;
  const title = project.seo?.title || (project.script ? normalizeScript(project.script, project).packaging.title : "") || project.name;
  return { title, image: pics[0] ?? fallback, image2: pics[1] ?? null };
}

function useFonts() {
  const [fonts, setFonts] = useState<Record<FontId, string> | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const f = readFonts();
    let alive = true;
    // Read in a microtask so this isn't a synchronous state update in the effect.
    void Promise.resolve().then(() => alive && setFonts(f));
    void loadFonts(f).then(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);
  return { fonts, ready };
}

function ThumbnailShell({ project }: { project: Project }) {
  const assets = useAssets((s) => s.assets);
  const assetsLoaded = useAssets((s) => s.loaded);
  const doc = useThumbnail((s) => s.doc);
  const ready = useThumbnail((s) => s.projectId === project.id);
  const save = useThumbnail((s) => s.save);
  const canUndo = useThumbnail((s) => s.past.length > 0);
  const canRedo = useThumbnail((s) => s.future.length > 0);
  const { fonts, ready: fontsReady } = useFonts();
  const wide = useMediaQuery("(min-width: 1024px)", true);
  const initial = useRef(project);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [picker, setPicker] = useState<{ kind: "image" | "video"; layerId: string | null } | null>(null);
  const [frameOf, setFrameOf] = useState<Asset | null>(null);
  const [templates, setTemplates] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [safeArea, setSafeArea] = useState(true);
  const [sideTab, setSideTab] = useState<"layers" | "inspector">("inspector");
  const [cutout, setCutout] = useState<CutoutState>({ running: false, phase: "", fraction: null });

  const shown = doc ?? emptyThumbnail();
  const refs = useMemo(() => imageRefs(shown), [shown]);
  const tInput = useMemo(() => templateInput(project, assets), [project, assets]);
  const templateRefs = useMemo(() => [tInput.image, tInput.image2].filter((x): x is string => !!x), [tInput]);
  const allRefs = useMemo(() => [...new Set([...refs, ...templateRefs])], [refs, templateRefs]);
  const images = useThumbImages(allRefs, assets, assetsLoaded);

  useEffect(() => {
    if (!useAssets.getState().loaded) void useAssets.getState().load();
    useThumbnail.getState().open(initial.current.id, normalizeThumbnail(initial.current.thumbnail));
    const flush = () => void useThumbnail.getState().flush();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      void useThumbnail.getState().close();
    };
  }, []);

  /* --------------------------------- Commands --------------------------------- */

  const start = (next: ThumbnailDoc) => {
    const st = useThumbnail.getState();
    if (st.doc) st.commit(next, null);
    else {
      st.open(project.id, next);
      void useProjects.getState().update(project.id, { thumbnail: next });
    }
  };

  const add = (layer: Layer) => {
    const st = useThumbnail.getState();
    if (!st.doc) return;
    st.commit(addLayer(st.doc, layer), layer.id);
    if (layer.type === "image" && !layer.assetId) setPicker({ kind: "image", layerId: layer.id });
  };

  const pickImage = (assetId: string) => {
    const target = picker?.layerId;
    setPicker(null);
    const st = useThumbnail.getState();
    if (!st.doc) return;
    if (target && st.doc.layers.some((l) => l.id === target)) st.commit(updateLayer(st.doc, target, { assetId }), target);
    else {
      const l = imageLayer(assetId, { name: "Image", x: 160, y: 90, w: 960, h: 540 });
      st.commit(addLayer(st.doc, l), l.id);
    }
  };

  const runCutout = async (layer: ImageLayer) => {
    const source = assets.find((a) => a.id === layer.assetId);
    if (!source) return toast("This image is no longer in the library.", "error");
    setCutout({ running: true, phase: "Loading the model…", fraction: null });
    try {
      const { assetRepo } = await import("@/lib/db");
      const blob = await assetRepo.getBlob(source.id);
      if (!blob) throw new Error("This image is no longer in the library.");
      const png = await removeBackground(blob, (p) => setCutout({ running: true, phase: p.phase === "loading" ? "Loading the model (first time only)…" : "Removing the background…", fraction: p.fraction }));
      const created = await useAssets.getState().addGenerated(png, { name: `${source.name} (cut-out)`, projectId: project.id, tags: ["cutout"], ...(source.license ? { license: source.license } : {}) });
      const st = useThumbnail.getState();
      if (st.doc && st.doc.layers.some((l) => l.id === layer.id)) st.commit(updateLayer(st.doc, layer.id, { assetId: created.id }), layer.id);
      toast("Background removed. The cut-out was saved to the library; undo goes back to the original.", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Background removal failed.", "error");
    } finally {
      setCutout({ running: false, phase: "", fraction: null });
    }
  };

  /* --------------------------------- Keyboard --------------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select, [contenteditable=true]") || document.querySelector("dialog[open]")) return;
      const st = useThumbnail.getState();
      if (!st.doc) return;
      const mod = e.ctrlKey || e.metaKey;
      const sel = st.doc.layers.find((l) => l.id === st.selection);
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        st.redo();
      } else if (!sel) {
        return;
      } else if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        const r = duplicateLayer(st.doc, sel.id);
        st.commit(r.doc, r.newId);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        st.commit(removeLayers(st.doc, [sel.id]), null);
      } else if (e.key.startsWith("Arrow") && !sel.locked) {
        e.preventDefault();
        const by = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -by : e.key === "ArrowRight" ? by : 0;
        const dy = e.key === "ArrowUp" ? -by : e.key === "ArrowDown" ? by : 0;
        st.commit(updateLayer(st.doc, sel.id, { x: sel.x + dx, y: sel.y + dy }));
      } else if (e.key === "]") st.commit(reorderLayer(st.doc, sel.id, e.shiftKey ? "front" : "up"));
      else if (e.key === "[") st.commit(reorderLayer(st.doc, sel.id, e.shiftKey ? "back" : "down"));
      else if (e.key === "Escape") st.select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* ---------------------------------- Render ---------------------------------- */

  const thumbAsset = assets.find((a) => a.id === project.thumbnailAssetId);
  const stale = !!thumbAsset && !!doc && doc.updatedAt > thumbAsset.createdAt;
  const inspector = <ThumbInspector doc={shown} textRef={textRef} onChangeImage={(layerId) => setPicker({ kind: "image", layerId })} onRemoveBackground={(l) => void runCutout(l)} cutout={cutout} />;
  const layers = <LayerList doc={shown} onAdd={add} onImage={() => setPicker({ kind: "image", layerId: null })} onFrame={() => setPicker({ kind: "video", layerId: null })} />;

  return (
    <Page className="max-w-none">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <BackToProject project={project} />
          <h1 className="mt-1.5 text-[26px] font-semibold tracking-tight text-ink-50">Thumbnail</h1>
        </div>
        {ready && doc && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={cx("mr-1 text-[12px]", save === "error" ? "text-rose-400" : "text-ink-500")} role="status">
              {SAVE_LABEL[save]}
            </span>
            <IconButton label="Undo (Ctrl+Z)" onClick={() => useThumbnail.getState().undo()} disabled={!canUndo}>
              <Undo2 className="size-4" />
            </IconButton>
            <IconButton label="Redo (Ctrl+Shift+Z)" onClick={() => useThumbnail.getState().redo()} disabled={!canRedo}>
              <Redo2 className="size-4" />
            </IconButton>
            <Button size="sm" variant="secondary" icon={<LayoutTemplate className="size-3.5" />} onClick={() => setTemplates(true)}>
              Templates
            </Button>
            <Button size="sm" variant="primary" icon={<Upload className="size-3.5" />} onClick={() => setExporting(true)}>
              Export
            </Button>
          </div>
        )}
      </div>

      {!ready ? (
        <div className="aspect-video max-h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" />
      ) : !doc ? (
        <TemplateGallery input={tInput} images={images} fonts={fonts} onPick={start} intro />
      ) : (
        <>
          {thumbAsset && (
            <p className="mb-3 text-[12.5px] text-ink-400">
              Project thumbnail: “{thumbAsset.name}”.{stale && <span className="text-amber-400"> The design has changed since; export again to update it.</span>}
            </p>
          )}
          <div className={cx("grid gap-4", wide ? "grid-cols-[220px_minmax(0,1fr)_300px]" : "grid-cols-1")}>
            {wide && <Panel className="max-h-[75vh] overflow-y-auto p-3">{layers}</Panel>}
            <div className="min-w-0 space-y-3">
              <Stage doc={doc} images={images} fonts={fonts} fontsReady={fontsReady} safeArea={safeArea} onEditText={() => textRef.current?.focus()} />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-400">
                <span>
                  {THUMB_W} × {THUMB_H} · Drag to move, handles to resize (Shift keeps proportions, Alt turns off snapping) · Arrows nudge · [ ] change order
                </span>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={safeArea} onChange={(e) => setSafeArea(e.target.checked)} className="size-3.5 accent-[var(--color-ember-500)]" />
                  Show where the length badge sits
                </label>
              </div>
              <Panel className="p-3">
                <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-500">How it looks small</h2>
                <div className="flex flex-wrap items-end gap-4 overflow-x-auto">
                  <ThumbPreview doc={doc} images={images} fonts={fonts} width={360} label="Search results (desktop)" badge="12:34" />
                  <ThumbPreview doc={doc} images={images} fonts={fonts} width={246} label="Home feed" badge="12:34" />
                  <ThumbPreview doc={doc} images={images} fonts={fonts} width={168} label="Suggested videos" badge="12:34" />
                </div>
              </Panel>
            </div>
            {wide && <Panel className="max-h-[75vh] overflow-y-auto p-3">{inspector}</Panel>}
          </div>
          {!wide && (
            <Panel className="mt-4 p-3">
              <div role="tablist" className="mb-3 flex gap-1 border-b border-ink-800">
                {(
                  [
                    ["inspector", "Properties"],
                    ["layers", "Layers"],
                  ] as const
                ).map(([t, label]) => (
                  <button key={t} type="button" role="tab" aria-selected={sideTab === t} onClick={() => setSideTab(t)} className={cx("-mb-px border-b-2 px-3 py-2 text-[13px] font-medium", sideTab === t ? "border-ember-500 text-ink-50" : "border-transparent text-ink-400")}>
                    {label}
                  </button>
                ))}
              </div>
              {sideTab === "inspector" ? inspector : layers}
            </Panel>
          )}
        </>
      )}

      <ImagePickerDialog
        open={!!picker}
        onClose={() => setPicker(null)}
        projectId={project.id}
        kind={picker?.kind ?? "image"}
        title={picker?.kind === "video" ? "Choose a video to take a frame from" : "Choose an image"}
        onPick={(id) => {
          if (picker?.kind === "video") {
            setPicker(null);
            setFrameOf(assets.find((a) => a.id === id) ?? null);
          } else pickImage(id);
        }}
      />
      <FrameGrab
        asset={frameOf}
        onClose={() => setFrameOf(null)}
        onSaved={(id) => {
          setFrameOf(null);
          pickImage(id);
        }}
      />
      <Dialog open={templates} onClose={() => setTemplates(false)} size="lg" title="Templates" description="Replaces the current design with a template built from this project's title and scene images. You can undo it.">
        <TemplateGallery
          input={tInput}
          images={images}
          fonts={fonts}
          onPick={(d) => {
            setTemplates(false);
            start(d);
          }}
        />
      </Dialog>
      {doc && <ThumbExport open={exporting} onClose={() => setExporting(false)} project={project} doc={doc} images={images} fonts={fonts} />}
    </Page>
  );
}

/* --------------------------------- Templates --------------------------------- */

function TemplateGallery({ input, images, fonts, onPick, intro }: { input: TemplateInput; images: Map<string, import("@/lib/thumbnail/render").ImageSource | "missing">; fonts: Record<FontId, string> | null; onPick: (doc: ThumbnailDoc) => void; intro?: boolean }) {
  // Built once per input so previews don't change ids on every render.
  const built = useMemo(() => TEMPLATES.map((t) => ({ t, doc: t.build(input) })), [input]);
  return (
    <div>
      {intro && (
        <div className="mb-4">
          <h2 className="text-[15px] font-semibold text-ink-100">Start from a template</h2>
          <p className="mt-1 text-[13px] text-ink-400">
            Built from {input.image ? "your first scene image" : "an empty picture slot"} and the title “{input.title}”. Everything can be changed afterwards.
          </p>
        </div>
      )}
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {built.map(({ t, doc }) => (
          <li key={t.id}>
            <button type="button" onClick={() => onPick(t.build(input))} className="group block w-full rounded-lg border border-ink-800 p-2 text-left hover:border-ember-500 focus-visible:border-ember-500">
              <TemplateThumb doc={doc} images={images} fonts={fonts} label={t.label} />
              <span className="mt-2 block text-[13px] font-medium text-ink-100">{t.label}</span>
              <span className="block text-[12px] text-ink-500">{t.description}</span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" onClick={() => onPick(emptyThumbnail())} className="flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-ink-700 text-[13px] text-ink-400 hover:border-ember-500 hover:text-ink-100">
            Blank canvas
          </button>
        </li>
      </ul>
    </div>
  );
}

function TemplateThumb({ doc, images, fonts, label }: { doc: ThumbnailDoc; images: Map<string, import("@/lib/thumbnail/render").ImageSource | "missing">; fonts: Record<FontId, string> | null; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="aspect-video w-full overflow-hidden rounded-md bg-ink-900">
      {w > 0 && <ThumbPreview doc={doc} images={images} fonts={fonts} width={w} label={`${label} preview`} badge={null} />}
    </div>
  );
}

/* ---------------------------------- Layers ---------------------------------- */

const LAYER_ICON = { image: ImageIcon, text: Type, shape: Square } as const;

function LayerList({ doc, onAdd, onImage, onFrame }: { doc: ThumbnailDoc; onAdd: (l: Layer) => void; onImage: () => void; onFrame: () => void }) {
  const selection = useThumbnail((s) => s.selection);
  const st = () => useThumbnail.getState();
  const commit = (fn: (d: ThumbnailDoc) => ThumbnailDoc, sel?: string | null) => {
    const s = st();
    if (s.doc) s.commit(fn(s.doc), sel);
  };
  const ordered = [...doc.layers].reverse();
  return (
    <div className="space-y-3">
      <div>
        <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-500">Add</h2>
        <div className="grid grid-cols-2 gap-1.5">
          <Button size="sm" variant="secondary" icon={<Type className="size-3.5" />} onClick={() => onAdd(textLayer("Your *text*"))}>
            Text
          </Button>
          <Button size="sm" variant="secondary" icon={<ImageIcon className="size-3.5" />} onClick={onImage}>
            Image
          </Button>
          <Button size="sm" variant="secondary" icon={<Film className="size-3.5" />} onClick={onFrame}>
            Video frame
          </Button>
          <Button size="sm" variant="secondary" icon={<Square className="size-3.5" />} onClick={() => onAdd(shapeLayer("rect", {}, { fill: "#000000", fillOpacity: 0.6 }))}>
            Box
          </Button>
          <Button size="sm" variant="secondary" icon={<Circle className="size-3.5" />} onClick={() => onAdd(shapeLayer("ellipse"))}>
            Circle
          </Button>
          <Button size="sm" variant="secondary" icon={<ArrowRight className="size-3.5" />} onClick={() => onAdd(shapeLayer("arrow", { w: 260, h: 140 }))}>
            Arrow
          </Button>
        </div>
      </div>
      <div>
        <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-500">Layers (top first)</h2>
        {ordered.length === 0 ? (
          <p className="text-[12.5px] text-ink-500">No layers yet.</p>
        ) : (
          <ul className="space-y-1">
            {ordered.map((l, i) => {
              const Icon = LAYER_ICON[l.type];
              const sel = l.id === selection;
              return (
                <li key={l.id} className={cx("flex items-center gap-1 rounded-md border px-1.5 py-1", sel ? "border-ember-500/70 bg-ink-850" : "border-transparent hover:bg-ink-850")}>
                  <button type="button" onClick={() => st().select(l.id)} aria-pressed={sel} className={cx("flex min-w-0 flex-1 items-center gap-1.5 text-left text-[12.5px]", l.hidden ? "text-ink-500" : "text-ink-200")}>
                    <Icon className="size-3.5 shrink-0" />
                    <span className="truncate">{l.type === "text" && l.name === "Text" ? l.text.replace(/\*/g, "") || "Text" : l.name}</span>
                  </button>
                  <IconButton label={l.hidden ? `Show ${l.name}` : `Hide ${l.name}`} onClick={() => commit((d) => updateLayer(d, l.id, { hidden: !l.hidden }))} className="size-6">
                    {l.hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </IconButton>
                  <IconButton label={l.locked ? `Unlock ${l.name}` : `Lock ${l.name}`} onClick={() => commit((d) => updateLayer(d, l.id, { locked: !l.locked }))} className="size-6">
                    {l.locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
                  </IconButton>
                  <IconButton label={`Move ${l.name} up`} onClick={() => commit((d) => reorderLayer(d, l.id, "up"))} disabled={i === 0} className="size-6">
                    <ArrowUp className="size-3.5" />
                  </IconButton>
                  <IconButton label={`Move ${l.name} down`} onClick={() => commit((d) => reorderLayer(d, l.id, "down"))} disabled={i === ordered.length - 1} className="size-6">
                    <ArrowDown className="size-3.5" />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {selection && (
        <div className="flex gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            icon={<Copy className="size-3.5" />}
            onClick={() => {
              const s = st();
              if (!s.doc || !selection) return;
              const r = duplicateLayer(s.doc, selection);
              s.commit(r.doc, r.newId);
            }}
          >
            Duplicate
          </Button>
          <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => commit((d) => removeLayers(d, [selection]), null)}>
            Delete
          </Button>
        </div>
      )}
    </div>
  );
}
