"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, History, RotateCcw, Save, Sparkles, Trash2 } from "lucide-react";
import { AssetBrowser } from "@/components/assets/AssetBrowser";
import { Badge, Button, ButtonLink, Dialog, EmptyState, Field, Input, Page, Panel, PanelHeader, Select, Spinner, Textarea } from "@/components/ui";
import { CURRENT_PHASE, getModule, type ModuleId } from "@/config/modules";
import { revisionRepo } from "@/lib/db";
import { spokenWordCount } from "@/lib/docs";
import { normalizeTimeline, timelineDuration } from "@/lib/editor/model";
import { cx, formatDate, formatDuration, formatRelative } from "@/lib/format";
import { PROJECT_STATUSES, type ExportSettings, type Project, type ProjectStatus, type Revision } from "@/lib/types";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { describePublish, describeSeo, describeSound, describeThumbnail } from "./ProjectPicker";
import { formatLabel, ProjectMenu } from "./shared";

const AUTO_SNAPSHOT_INTERVAL = 6 * 60 * 60 * 1000;

/* -------------------------------- Pipeline ---------------------------------- */

function Pipeline({ project }: { project: Project }) {
  const allAssets = useAssets((s) => s.assets);
  const counts = useMemo(() => {
    const c = { video: 0, audio: 0, image: 0 };
    for (const a of allAssets) if (a.projectId === project.id) c[a.kind]++;
    return c;
  }, [allAssets, project.id]);

  const words = project.script ? spokenWordCount(project.script.text ?? "") : 0;
  const scenes = project.storyboard?.scenes?.length ?? 0;
  const sentences = project.narration?.segments.length ?? 0;
  const voiced = project.narration?.segments.filter((s) => s.take).length ?? 0;
  const illustrated = project.storyboard?.scenes?.filter((s) => s.imageAssetId).length ?? 0;
  const imageState = scenes ? `${illustrated} of ${scenes} scenes` : counts.image ? `${counts.image} in project` : "None yet";
  const animated = project.storyboard?.scenes?.filter((s) => s.videoAssetId).length ?? 0;
  const animState = scenes ? `${animated} of ${scenes} scenes` : counts.video ? `${counts.video} clip${counts.video === 1 ? "" : "s"}` : "None yet";
  const voiceState = sentences ? `${voiced} of ${sentences} voiced` : counts.audio ? `${counts.audio} audio file${counts.audio === 1 ? "" : "s"}` : "Not started";
  const timeline = normalizeTimeline(project.timeline);
  const editState = timeline?.clips.length ? `${formatDuration(timelineDuration(timeline))} cut` : "Not started";
  const narrationTracks = new Set(timeline?.tracks.filter((t) => t.role === "narration").map((t) => t.id) ?? []);
  const soundClips = timeline?.clips.filter((c) => c.type === "audio" && !narrationTracks.has(c.trackId)).length ?? 0;
  const exports = allAssets.filter((a) => a.projectId === project.id && a.tags.includes("export")).length;
  const steps: { module: ModuleId; label: string; state: string; done: boolean; href?: string }[] = [
    { module: "script", label: "Script", state: words ? `${words.toLocaleString()} words` : "Not started", done: words > 0, href: `/script/${project.id}` },
    { module: "storyboard", label: "Storyboard", state: scenes ? `${scenes} scene${scenes === 1 ? "" : "s"}` : "Not started", done: scenes > 0, href: `/storyboard/${project.id}` },
    { module: "images", label: "Images", state: imageState, done: illustrated > 0 && illustrated === scenes, href: `/images/${project.id}` },
    { module: "animation", label: "Animation", state: animState, done: animated > 0 && animated === scenes, href: `/animation/${project.id}` },
    { module: "voice", label: "Voice", state: voiceState, done: voiced > 0 && voiced === sentences, href: `/voice/${project.id}` },
    { module: "editor", label: "Edit", state: editState, done: !!timeline?.clips.length, href: `/editor/${project.id}` },
    { module: "audio", label: "Sound", state: describeSound(project), done: !!timeline && soundClips > 0, href: `/audio/${project.id}` },
    { module: "editor", label: "Export", state: exports ? `${exports} export${exports === 1 ? "" : "s"} in library` : `${project.exportSettings.resolution} · ${project.exportSettings.fps} fps`, done: exports > 0, href: `/editor/${project.id}` },
    { module: "thumbnails", label: "Thumbnail", state: describeThumbnail(project), done: !!project.thumbnailAssetId, href: `/thumbnails/${project.id}` },
    { module: "seo", label: "SEO", state: describeSeo(project), done: !!(project.seo?.title.trim() && project.seo.summary.trim()), href: `/seo/${project.id}` },
    { module: "channel", label: "Publish", state: describePublish(project), done: !!project.youtube?.videoId, href: `/channel/${project.id}` },
  ];

  return (
    <ol className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-panel)] border border-ink-800 bg-ink-800 sm:grid-cols-4">
      {steps.map((s, i) => {
        const m = getModule(s.module);
        const available = m.phase <= CURRENT_PHASE;
        return (
          <li key={s.label} className="bg-ink-900">
            <Link href={s.href ?? m.href} className="group flex h-full flex-col gap-2 p-3.5 transition-colors hover:bg-ink-850">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] text-ink-500">{String(i + 1).padStart(2, "0")}</span>
                {s.done ? <Check className="size-3.5 text-sage-400" /> : !available && <span className="font-mono text-[9.5px] text-ink-500">P{m.phase}</span>}
              </div>
              <div className="flex items-center gap-2">
                <m.icon className={cx("size-4", s.done ? "text-ember-400" : "text-ink-400")} />
                <span className="text-[13px] font-medium text-ink-100">{s.label}</span>
              </div>
              <span className="text-[11.5px] text-ink-400">{s.state}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------------------------- Notes ----------------------------------- */

function NotesPanel({ project }: { project: Project }) {
  const update = useProjects((s) => s.update);
  const [text, setText] = useState(project.notes);
  const [state, setState] = useState<"saved" | "dirty" | "saving">("saved");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<string | null>(null);

  const flush = useCallback(async () => {
    if (pending.current == null) return;
    const value = pending.current;
    pending.current = null;
    setState("saving");
    await update(project.id, { notes: value });
    setState(pending.current == null ? "saved" : "dirty");
  }, [project.id, update]);

  // Pick up external changes (e.g. a snapshot restore) when there are no local edits.
  useEffect(() => {
    if (pending.current == null && state === "saved") setText(project.notes);
  }, [project.notes]); // eslint-disable-line react-hooks/exhaustive-deps

  // Save on unmount / when hidden.
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    void flush();
  }, [flush]);

  return (
    <Panel>
      <PanelHeader
        title="Notes"
        description="Research, references and ideas for this video."
        actions={<span className="font-mono text-[11px] text-ink-500" aria-live="polite">{state === "saving" ? "Saving…" : state === "dirty" ? "Unsaved" : "Saved"}</span>}
      />
      <div className="p-4">
        <Textarea
          aria-label="Project notes"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            pending.current = e.target.value;
            setState("dirty");
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void flush(), 700);
          }}
          onBlur={() => void flush()}
          placeholder="Write anything. It autosaves."
          className="min-h-44 resize-y"
        />
      </div>
    </Panel>
  );
}

/* ------------------------------ Export settings ----------------------------- */

function ExportPanel({ project }: { project: Project }) {
  const update = useProjects((s) => s.update);
  const set = (patch: Partial<ExportSettings>) => void update(project.id, { exportSettings: { ...project.exportSettings, ...patch } });
  const es = project.exportSettings;
  return (
    <Panel>
      <PanelHeader title="Export settings" description="Saved with the project and used by the renderer." />
      <div className="grid grid-cols-3 gap-3 p-4">
        <Field label="Resolution" htmlFor="es-res">
          <Select id="es-res" value={es.resolution} onChange={(e) => set({ resolution: e.target.value as ExportSettings["resolution"] })}>
            <option value="720p">720p</option>
            <option value="1080p">1080p</option>
            <option value="2160p">4K</option>
          </Select>
        </Field>
        <Field label="Frame rate" htmlFor="es-fps">
          <Select id="es-fps" value={es.fps} onChange={(e) => set({ fps: Number(e.target.value) as ExportSettings["fps"] })}>
            <option value={24}>24 fps</option>
            <option value={30}>30 fps</option>
            <option value={60}>60 fps</option>
          </Select>
        </Field>
        <Field label="Aspect" htmlFor="es-aspect">
          <Select id="es-aspect" value={es.aspect} onChange={(e) => set({ aspect: e.target.value as ExportSettings["aspect"] })}>
            <option value="16:9">16:9</option>
            <option value="9:16">9:16</option>
            <option value="1:1">1:1</option>
          </Select>
        </Field>
      </div>
      <p className="border-t border-ink-800 px-4 py-3 text-[12px] text-ink-400">
        MP4 rendering arrives with the Video Editor in phase 6. 4K availability will depend on your browser&apos;s encoder.
      </p>
    </Panel>
  );
}

/* --------------------------------- History ---------------------------------- */

function HistoryPanel({ project }: { project: Project }) {
  const snapshot = useProjects((s) => s.snapshot);
  const restore = useProjects((s) => s.restore);
  const [revs, setRevs] = useState<Revision[] | null>(null);
  const [label, setLabel] = useState("");
  const [confirm, setConfirm] = useState<Revision | null>(null);

  const reload = useCallback(() => revisionRepo.list(project.id).then(setRevs).catch(() => setRevs([])), [project.id]);
  useEffect(() => {
    void reload();
  }, [reload]);

  // Automatic snapshot when the workspace is opened and the last one is old.
  const autoDone = useRef(false);
  useEffect(() => {
    if (!revs || autoDone.current) return;
    autoDone.current = true;
    const last = revs[0];
    if (!last || (Date.now() - last.createdAt > AUTO_SNAPSHOT_INTERVAL && project.updatedAt > last.createdAt)) {
      void snapshot(project.id, "Automatic snapshot").then(reload);
    }
  }, [revs, project.id, project.updatedAt, snapshot, reload]);

  return (
    <Panel>
      <PanelHeader title="Revision history" description="Snapshots of the project document. Media files are not versioned." />
      <form
        className="flex gap-2 border-b border-ink-800 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          await snapshot(project.id, label.trim() || "Manual snapshot");
          setLabel("");
          await reload();
          toast({ tone: "success", title: "Snapshot saved" });
        }}
      >
        <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (optional)" aria-label="Snapshot label" maxLength={60} />
        <Button type="submit" icon={<Save className="size-4" />}>Save</Button>
      </form>
      {revs === null ? (
        <div className="flex justify-center p-6"><Spinner className="text-ink-400" /></div>
      ) : revs.length === 0 ? (
        <p className="p-4 text-[13px] text-ink-400">No snapshots yet.</p>
      ) : (
        <ul className="max-h-72 divide-y divide-ink-800 overflow-y-auto">
          {revs.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
              <History className="size-4 shrink-0 text-ink-500" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] text-ink-100">{r.label}</p>
                <p className="font-mono text-[10.5px] text-ink-500">{new Date(r.createdAt).toLocaleString()} · {r.snapshot.name}</p>
              </div>
              <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => setConfirm(r)}>Restore</Button>
              <button type="button" aria-label="Delete snapshot" className="text-ink-500 hover:text-rose-400" onClick={async () => { await revisionRepo.remove(r.id); await reload(); }}>
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        size="sm"
        title="Restore this snapshot?"
        description={confirm ? `The project will return to “${confirm.label}” from ${formatRelative(confirm.createdAt)}. The current state is saved as a snapshot first, so you can undo this.` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={async () => {
                if (!confirm) return;
                await restore(confirm);
                setConfirm(null);
                await reload();
                toast({ tone: "success", title: "Snapshot restored" });
              }}
            >
              Restore
            </Button>
          </>
        }
      />
    </Panel>
  );
}

/* -------------------------------- Workspace --------------------------------- */

function NameInput({ name, onCommit }: { name: string; onCommit: (n: string) => void }) {
  const [draft, setDraft] = useState(name);
  const commit = () => {
    const n = draft.trim();
    if (n && n !== name) onCommit(n);
    else setDraft(name);
  };
  return (
    <input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") { setDraft(name); requestAnimationFrame(() => (e.target as HTMLInputElement).blur()); }
      }}
      aria-label="Project name"
      maxLength={120}
      className="w-full truncate rounded-lg bg-transparent text-[28px] font-semibold tracking-tight text-ink-50 hover:bg-ink-900 focus:bg-ink-900 focus:outline-none sm:text-[32px]"
    />
  );
}

export function ProjectWorkspace({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const project = useProjects((s) => s.projects.find((p) => p.id === id));
  const loaded = useProjects((s) => s.loaded);
  const update = useProjects((s) => s.update);

  // Project data lives in IndexedDB, so the tab title is set on the client.
  const projectName = project?.name;
  useEffect(() => {
    if (projectName) document.title = `${projectName} · Kiln Studio`;
  }, [projectName]);

  if (!loaded) {
    return <Page><div className="h-40 animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>;
  }
  if (!project) {
    return (
      <Page>
        <EmptyState title="Project not found" description="It may have been deleted, or it was created in a different browser." action={<ButtonLink href="/projects" icon={<ArrowLeft className="size-4" />}>All projects</ButtonLink>} />
      </Page>
    );
  }

  return (
    <Page>
      <Link href="/projects" className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-ink-400 hover:text-ink-100">
        <ArrowLeft className="size-3.5" /> All projects
      </Link>

      <header className="mb-6 flex flex-wrap items-start gap-4">
        <div className="min-w-[min(100%,22rem)] flex-1">
          {/* Keyed by name so a rename from elsewhere (dialog, restore) resets the draft. */}
          <NameInput key={project.name} name={project.name} onCommit={(n) => void update(project.id, { name: n })} />
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-ink-400">
            <Badge>{formatLabel(project)}</Badge>
            <Badge>{project.exportSettings.aspect}</Badge>
            {project.niche && <Badge tone="azure">{project.niche}</Badge>}
            <span>· Target {formatDate(project.targetDate)}</span>
            <span>· Edited {formatRelative(project.updatedAt)}</span>
          </div>
          {project.description && <p className="mt-3 max-w-3xl text-[14px] text-ink-300">{project.description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ButtonLink href={`/assistant?project=${project.id}`} variant="ghost" icon={<Sparkles className="size-4" />}>
            Ask the assistant
          </ButtonLink>
          <Select
            aria-label="Project status"
            value={project.status}
            onChange={(e) => void update(project.id, { status: e.target.value as ProjectStatus })}
            className="w-auto"
          >
            {PROJECT_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
          <ProjectMenu project={project} onDeleted={() => router.push("/projects")} />
        </div>
      </header>

      <Pipeline project={project} />

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel>
          <PanelHeader title="Project media" description="Drop files here to import them straight into this project." />
          <div className="p-4">
            <AssetBrowser projectId={project.id} compact />
          </div>
        </Panel>
        <div className="space-y-6">
          <NotesPanel key={project.id} project={project} />
          <ExportPanel project={project} />
          <HistoryPanel project={project} />
        </div>
      </div>
    </Page>
  );
}
