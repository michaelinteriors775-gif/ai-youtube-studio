"use client";

import { Clapperboard, Film, Keyboard, Redo2, RefreshCw, Undo2, Wand2 } from "lucide-react";
import { use, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BackToProject, ProjectScoped } from "@/components/projects/ProjectScoped";
import { Button, ButtonLink, Dialog, EmptyState, IconButton, Kbd, Page, Panel, Select } from "@/components/ui";
import { assembleTimeline, narrationPlacement, resyncNarration, type AssembleOptions } from "@/lib/editor/assemble";
import { MediaCache } from "@/lib/editor/media";
import { clipEnd, duplicateClips, emptyTimeline, moveClip, normalizeTimeline, removeClips, splitClip, TRANSITIONS, type TimelineDoc, type TransitionKind } from "@/lib/editor/model";
import { normalizeStoryboard } from "@/lib/docs";
import { cx } from "@/lib/format";
import type { Project } from "@/lib/types";
import { useAssets } from "@/stores/assets";
import { useEditor, type SaveState } from "@/stores/editor";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { ExportDialog } from "./ExportDialog";
import { Inspector } from "./Inspector";
import { MediaBin } from "./MediaBin";
import { Preview } from "./Preview";
import { PlayerContext, useMediaInfo, usePlayerState } from "./shared";
import { Timeline } from "./Timeline";

export function VideoEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectScoped id={id} backHref="/editor" backLabel="Choose another project">
      {(project) => <EditorShell key={project.id} project={project} />}
    </ProjectScoped>
  );
}

/* ------------------------------ Layout helpers ------------------------------ */

const wideQuery = "(min-width: 1024px)";
function subscribeWide(cb: () => void) {
  const m = window.matchMedia(wideQuery);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}
const useWide = () =>
  useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(wideQuery).matches,
    () => true,
  );

const SAVE_LABEL: Record<SaveState, string> = { saved: "Saved", pending: "Unsaved changes", saving: "Saving…", error: "Couldn't save — check browser storage" };

const persistNow = (projectId: string, doc: TimelineDoc) => useProjects.getState().update(projectId, { timeline: doc });

/* ---------------------------------- Shell ---------------------------------- */

function EditorShell({ project }: { project: Project }) {
  const cache = useMemo(() => new MediaCache(), []);
  const playerApi = usePlayerState();
  const info = useMediaInfo(project);
  const doc = useEditor((s) => s.doc);
  const ready = useEditor((s) => s.projectId === project.id);
  const save = useEditor((s) => s.save);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const wide = useWide();
  const [assembling, setAssembling] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [sideTab, setSideTab] = useState<"media" | "inspector">("inspector");
  const fps = project.exportSettings.fps;
  // The project prop changes on every save; only its first value opens the editor.
  const initial = useRef(project);

  useEffect(() => {
    if (!useAssets.getState().loaded) void useAssets.getState().load();
    useEditor.getState().open(initial.current.id, normalizeTimeline(initial.current.timeline));
    const flush = () => void useEditor.getState().flush();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      void useEditor.getState().close();
      cache.dispose();
    };
  }, [cache]);

  /* ------------------------------ Edit commands ------------------------------ */

  const split = () => {
    const { doc: d, selection, playhead, commit } = useEditor.getState();
    if (!d) return;
    const under = d.clips.filter((c) => playhead > c.start && playhead < clipEnd(c));
    const targets = selection.length ? under.filter((c) => selection.includes(c.id)) : under;
    if (!targets.length) return toast(selection.length ? "The playhead isn't over the selected clip." : "No clip under the playhead to split.", "neutral");
    let next = d;
    const rights: string[] = [];
    for (const c of targets) {
      const r = splitClip(next, c.id, playhead);
      next = r.doc;
      if (r.rightId) rights.push(r.rightId);
    }
    commit(next, rights);
  };
  const remove = () => {
    const { doc: d, selection, commit } = useEditor.getState();
    if (d && selection.length) commit(removeClips(d, selection), []);
  };
  const duplicate = () => {
    const { doc: d, selection, commit } = useEditor.getState();
    if (!d || !selection.length) return;
    const r = duplicateClips(d, selection);
    commit(r.doc, r.newIds);
  };

  /* --------------------------------- Keyboard --------------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el && (el.closest("input, textarea, select, [contenteditable=true]") || document.querySelector("dialog[open]"))) return;
      const st = useEditor.getState();
      const player = playerApi.player;
      const mod = e.ctrlKey || e.metaKey;
      const frame = 1 / fps;
      const k = e.key;
      if (k === " " || k === "k") {
        e.preventDefault();
        if (!player) return;
        if (player.isPlaying) player.pause();
        else player.play();
        playerApi.setPlaying(player.isPlaying);
      } else if (mod && k.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
      } else if (mod && k.toLowerCase() === "y") {
        e.preventDefault();
        st.redo();
      } else if (mod && k.toLowerCase() === "d") {
        e.preventDefault();
        duplicate();
      } else if (!mod && k.toLowerCase() === "s") {
        e.preventDefault();
        split();
      } else if (k === "Delete" || k === "Backspace") {
        if (st.selection.length) {
          e.preventDefault();
          remove();
        }
      } else if (k === "ArrowLeft" || k === "ArrowRight") {
        e.preventDefault();
        const dir = k === "ArrowLeft" ? -1 : 1;
        const by = (e.shiftKey ? 1 : frame) * dir;
        if (e.altKey && st.doc && st.selection.length) {
          let next = st.doc;
          for (const id of st.selection) {
            const c = next.clips.find((x) => x.id === id);
            if (c) next = moveClip(next, id, c.start + by);
          }
          st.commit(next);
        } else player?.seek(Math.max(0, st.playhead + by));
      } else if (k === "Home") {
        e.preventDefault();
        player?.seek(0);
      } else if (k === "End") {
        e.preventDefault();
        if (st.doc) player?.seek(Math.max(0, ...st.doc.clips.map(clipEnd)));
      } else if (k === "=" || k === "+") st.setZoom(st.zoom * 1.25);
      else if (k === "-") st.setZoom(st.zoom / 1.25);
      else if (k === "Escape") st.select([]);
      else if (k === "?") setShortcuts(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playerApi, fps]);

  /* ---------------------------------- Render ---------------------------------- */

  const narrationStale = !!doc && !!project.narration && project.narration.segments.some((s) => s.take) && doc.narrationSyncedAt !== project.narration.updatedAt;

  return (
    <PlayerContext.Provider value={playerApi}>
      <Page className="max-w-none">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <BackToProject project={project} />
            <h1 className="mt-1.5 text-[26px] font-semibold tracking-tight text-ink-50">Editor</h1>
          </div>
          {ready && doc && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={cx("mr-1 text-[12px]", save === "error" ? "text-rose-400" : "text-ink-500")} role="status">
                {SAVE_LABEL[save]}
              </span>
              <IconButton label="Undo (Ctrl+Z)" onClick={() => useEditor.getState().undo()} disabled={!canUndo}>
                <Undo2 className="size-4" />
              </IconButton>
              <IconButton label="Redo (Ctrl+Shift+Z)" onClick={() => useEditor.getState().redo()} disabled={!canRedo}>
                <Redo2 className="size-4" />
              </IconButton>
              <IconButton label="Keyboard shortcuts (?)" onClick={() => setShortcuts(true)}>
                <Keyboard className="size-4" />
              </IconButton>
              <Button size="sm" variant="secondary" icon={<Wand2 className="size-3.5" />} onClick={() => setAssembling(true)}>
                Rebuild from storyboard
              </Button>
              <Button size="sm" variant="primary" icon={<Film className="size-3.5" />} onClick={() => setExporting(true)} disabled={!doc.clips.length}>
                Export
              </Button>
            </div>
          )}
        </div>

        {!ready ? (
          <div className="h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" />
        ) : !doc ? (
          <StartPanel project={project} onAssemble={() => setAssembling(true)} />
        ) : (
          <>
            {narrationStale && (
              <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-amber-400/40 bg-amber-900 px-3 py-2 text-[12.5px] text-ink-100">
                <RefreshCw className="size-4 text-amber-400" />
                <span className="flex-1">The narration changed in Voice Studio since it was placed here.</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const st = useEditor.getState();
                    const hadCaptions = st.doc!.clips.some((c) => st.doc!.tracks.find((t) => t.id === c.trackId)?.role === "captions");
                    const r = resyncNarration(st.doc!, project, hadCaptions);
                    st.commit(r.doc);
                    toast(`Narration track updated: ${r.placed} sentence${r.placed === 1 ? "" : "s"}${hadCaptions ? " and their captions" : ""}${r.missing ? `; ${r.missing} without audio left out` : ""}.`, "success");
                  }}
                >
                  Update narration track
                </Button>
              </div>
            )}
            <div className={cx("grid gap-4", wide ? "grid-cols-[240px_minmax(0,1fr)_290px]" : "grid-cols-1")}>
              {wide && (
                <Panel className="flex max-h-[62vh] min-h-0 flex-col p-3">
                  <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-500">Media</h2>
                  <MediaBin projectId={project.id} />
                </Panel>
              )}
              <Preview cache={cache} aspect={project.exportSettings.aspect} fps={fps} />
              {wide && (
                <Panel className="max-h-[62vh] overflow-y-auto p-3">
                  <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-ink-500">Properties</h2>
                  <Inspector info={info} />
                </Panel>
              )}
            </div>
            <div className="mt-4">
              <Timeline info={info} fps={fps} onSplit={split} onDelete={remove} onDuplicate={duplicate} />
            </div>
            {!wide && (
              <Panel className="mt-4 p-3">
                <div role="tablist" className="mb-3 flex gap-1 border-b border-ink-800">
                  {(
                    [
                      ["inspector", "Properties"],
                      ["media", "Media"],
                    ] as const
                  ).map(([t, label]) => (
                    <button key={t} type="button" role="tab" aria-selected={sideTab === t} onClick={() => setSideTab(t)} className={cx("-mb-px border-b-2 px-3 py-2 text-[13px] font-medium", sideTab === t ? "border-ember-500 text-ink-50" : "border-transparent text-ink-400")}>
                      {label}
                    </button>
                  ))}
                </div>
                {sideTab === "inspector" ? (
                  <Inspector info={info} />
                ) : (
                  <div className="max-h-[50vh]">
                    <MediaBin projectId={project.id} />
                  </div>
                )}
              </Panel>
            )}
          </>
        )}

        <AssembleDialog open={assembling} onClose={() => setAssembling(false)} project={project} replacing={!!doc?.clips.length} />
        {doc && <ExportDialog open={exporting} onClose={() => setExporting(false)} project={project} cache={cache} info={info} />}
        <ShortcutsDialog open={shortcuts} onClose={() => setShortcuts(false)} />
      </Page>
    </PlayerContext.Provider>
  );
}

/* ---------------------------------- Start ---------------------------------- */

function StartPanel({ project, onAssemble }: { project: Project; onAssemble: () => void }) {
  const scenes = normalizeStoryboard(project.storyboard).scenes.length;
  return (
    <EmptyState
      icon={<Clapperboard className="size-5" />}
      title="Start the edit"
      description={
        scenes
          ? "Build a first cut from the storyboard: each scene's clip or image, the Voice Studio narration and captions, all as editable clips. Or start with empty tracks."
          : "There's no storyboard yet, so start with empty tracks and add media from the library, or make a storyboard first."
      }
      action={
        <div className="flex flex-wrap justify-center gap-2">
          {scenes > 0 ? (
            <Button variant="primary" icon={<Wand2 className="size-4" />} onClick={onAssemble}>
              Build from storyboard
            </Button>
          ) : (
            <ButtonLink href={`/storyboard/${project.id}`} variant="primary">
              Open Storyboard
            </ButtonLink>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              const d = emptyTimeline();
              useEditor.getState().open(project.id, d);
              void persistNow(project.id, d);
            }}
          >
            Start with empty tracks
          </Button>
        </div>
      }
    />
  );
}

function AssembleDialog({ open, onClose, project, replacing }: { open: boolean; onClose: () => void; project: Project; replacing: boolean }) {
  const assets = useAssets((s) => s.assets);
  const [opts, setOpts] = useState<AssembleOptions>({ transition: "crossfade", captions: true, motion: true });
  const board = normalizeStoryboard(project.storyboard);
  const ids = new Set(assets.map((a) => a.id));
  const withClip = board.scenes.filter((s) => s.videoAssetId && ids.has(s.videoAssetId)).length;
  const withImage = board.scenes.filter((s) => !(s.videoAssetId && ids.has(s.videoAssetId)) && s.imageAssetId && ids.has(s.imageAssetId)).length;
  const bare = board.scenes.length - withClip - withImage;
  const nar = narrationPlacement(project.narration);

  const run = () => {
    const { doc, report } = assembleTimeline(project, assets, opts);
    const st = useEditor.getState();
    if (st.doc) st.commit(doc, []);
    else {
      st.open(project.id, doc);
      void persistNow(project.id, doc);
    }
    onClose();
    toast(`Built ${report.scenes} scene${report.scenes === 1 ? "" : "s"}${report.narrated ? ` with ${report.narrated} narration sentence${report.narrated === 1 ? "" : "s"}` : ""}.${report.missingVisual.length ? ` Scene${report.missingVisual.length === 1 ? "" : "s"} ${report.missingVisual.join(", ")} had no picture and ${report.missingVisual.length === 1 ? "is a gap" : "are gaps"}.` : ""}`, "success");
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={replacing ? "Rebuild from storyboard?" : "Build from storyboard"}
      description={replacing ? "This replaces the whole timeline with a fresh build. You can undo it (Ctrl+Z)." : "Places every scene, the narration and captions on the timeline."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={run} disabled={!board.scenes.length}>
            {replacing ? "Rebuild" : "Build"}
          </Button>
        </>
      }
    >
      <ul className="space-y-1 text-[12.5px] text-ink-300">
        <li>
          {board.scenes.length} scene{board.scenes.length === 1 ? "" : "s"}: {withClip} with a clip, {withImage} with an image{bare ? `, ${bare} with neither (left as a gap)` : ""}.
        </li>
        <li>
          {nar.placed.length ? `${nar.placed.length} narration sentence${nar.placed.length === 1 ? "" : "s"} with audio (${Math.round(nar.end)} s)` : "No narration audio yet; scene lengths come from the storyboard estimates"}
          {nar.missing ? `; ${nar.missing} without audio left out` : ""}.
        </li>
      </ul>
      <div className="mt-4 space-y-3">
        <label className="flex items-center gap-2 text-[12.5px] text-ink-200">
          Between scenes:
          <Select aria-label="Transition between scenes" className="h-8 w-auto text-[12.5px]" value={opts.transition} onChange={(e) => setOpts({ ...opts, transition: e.target.value as TransitionKind })}>
            {TRANSITIONS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex items-center gap-2 text-[12.5px] text-ink-200">
          <input type="checkbox" checked={opts.motion} onChange={(e) => setOpts({ ...opts, motion: e.target.checked })} className="size-4 accent-[var(--color-ember-500)]" />
          Pan &amp; zoom on scenes that only have an image
        </label>
        <label className="flex items-center gap-2 text-[12.5px] text-ink-200">
          <input type="checkbox" checked={opts.captions} disabled={!nar.placed.length} onChange={(e) => setOpts({ ...opts, captions: e.target.checked })} className="size-4 accent-[var(--color-ember-500)]" />
          Captions from the narration text
        </label>
      </div>
    </Dialog>
  );
}

function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rows: [string, string][] = [
    ["Space or K", "Play / pause"],
    ["← / →", "Move the playhead one frame (Shift: one second)"],
    ["Alt + ← / →", "Nudge selected clips one frame (Shift: one second)"],
    ["Home / End", "Go to start / end"],
    ["S", "Split at the playhead"],
    ["Delete", "Delete selected clips"],
    ["Ctrl + D", "Duplicate selected clips"],
    ["Ctrl + Z / Ctrl + Shift + Z", "Undo / redo"],
    ["= / -", "Zoom the timeline"],
    ["Shift + click", "Add a clip to the selection"],
    ["Esc", "Clear the selection"],
  ];
  return (
    <Dialog open={open} onClose={onClose} title="Keyboard shortcuts" size="sm">
      <dl className="space-y-1.5 text-[12.5px]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-3">
            <dt className="w-44 shrink-0">
              <Kbd>{k}</Kbd>
            </dt>
            <dd className="text-ink-300">{v}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
