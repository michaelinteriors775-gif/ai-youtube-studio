"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Copy, Download, FolderOpen, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { Badge, Button, Dialog } from "@/components/ui";
import { AssetThumb } from "@/components/ui/media";
import { exportProjectJson } from "@/lib/download";
import { cx, formatDate, formatRelative } from "@/lib/format";
import { PROJECT_STATUSES, VIDEO_FORMATS, type Project, type ProjectStatus } from "@/lib/types";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { ProjectFormDialog } from "./ProjectFormDialog";

export const statusTone: Record<ProjectStatus, "neutral" | "ember" | "sage" | "azure" | "amber"> = {
  idea: "neutral",
  scripting: "azure",
  production: "amber",
  editing: "ember",
  ready: "sage",
  published: "sage",
};

export function StatusBadge({ status }: { status: ProjectStatus }) {
  return <Badge tone={statusTone[status]}>{PROJECT_STATUSES.find((s) => s.id === status)?.label}</Badge>;
}

export function formatLabel(p: Project) {
  return VIDEO_FORMATS.find((f) => f.id === p.format)?.label ?? p.format;
}

/** Delete confirmation that lets the user keep or remove the project's media. */
export function DeleteProjectDialog({ project, open, onClose, onDeleted }: { project: Project; open: boolean; onClose: () => void; onDeleted?: () => void }) {
  const remove = useProjects((s) => s.remove);
  const reloadAssets = useAssets((s) => s.load);
  const assetCount = useAssets((s) => s.assets.filter((a) => a.projectId === project.id).length);
  const [deleteAssets, setDeleteAssets] = useState(false);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    try {
      await remove(project.id, deleteAssets);
      await reloadAssets();
      toast({ tone: "success", title: "Project deleted", description: project.name });
      onClose();
      onDeleted?.();
    } catch (e) {
      toast({ tone: "error", title: "Could not delete project", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={`Delete “${project.name}”?`}
      description="The project, its saved revisions and its narration audio will be permanently removed from this browser."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="danger" onClick={confirm} loading={busy} icon={<Trash2 className="size-4" />}>Delete project</Button>
        </>
      }
    >
      {assetCount > 0 && (
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-ink-700 bg-ink-850 p-3 text-[13px]">
          <input type="checkbox" checked={deleteAssets} onChange={(e) => setDeleteAssets(e.target.checked)} className="mt-0.5 accent-[var(--color-ember-500)]" />
          <span>
            <span className="font-medium text-ink-100">Also delete its {assetCount} media file{assetCount > 1 ? "s" : ""}</span>
            <span className="mt-0.5 block text-ink-400">Unchecked, they stay in the Asset Library, unassigned.</span>
          </span>
        </label>
      )}
    </Dialog>
  );
}

/** "…" menu shared by project cards and the workspace header. */
export function ProjectMenu({ project, align = "right", onDeleted }: { project: Project; align?: "left" | "right"; onDeleted?: () => void }) {
  const router = useRouter();
  const duplicate = useProjects((s) => s.duplicate);
  const assets = useAssets((s) => s.assets);
  const [open, setOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  // Transient menu: close when the route is hidden.
  useLayoutEffect(() => () => setOpen(false), []);

  const item = "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] text-ink-200 hover:bg-ink-800 hover:text-ink-50";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={`Actions for ${project.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }}
        className="inline-flex size-8 items-center justify-center rounded-lg text-ink-300 hover:bg-ink-800 hover:text-ink-50"
      >
        <MoreHorizontal className="size-4" />
      </button>
      {open && (
        <div role="menu" onClick={(e) => e.stopPropagation()} className={cx("absolute top-9 z-20 w-48 rounded-xl border border-ink-700 bg-ink-850 p-1 shadow-2xl", align === "right" ? "right-0" : "left-0")}>
          <button role="menuitem" className={item} onClick={() => { setOpen(false); router.push(`/projects/${project.id}`); }}><FolderOpen className="size-4" />Open workspace</button>
          <button role="menuitem" className={item} onClick={() => { setOpen(false); setEditOpen(true); }}><Pencil className="size-4" />Rename & details</button>
          <button
            role="menuitem"
            className={item}
            onClick={async () => {
              setOpen(false);
              const copy = await duplicate(project.id);
              toast({ tone: "success", title: "Project duplicated", description: copy.name, action: { label: "Open copy", run: () => router.push(`/projects/${copy.id}`) } });
            }}
          >
            <Copy className="size-4" />Duplicate
          </button>
          <button role="menuitem" className={item} onClick={() => { setOpen(false); exportProjectJson(project, assets); }}><Download className="size-4" />Export project file</button>
          <div className="my-1 h-px bg-ink-700" />
          <button role="menuitem" className={cx(item, "text-rose-400 hover:text-rose-400")} onClick={() => { setOpen(false); setDeleteOpen(true); }}><Trash2 className="size-4" />Delete…</button>
        </div>
      )}
      {editOpen && <ProjectFormDialog key={project.id} open onClose={() => setEditOpen(false)} project={project} />}
      <DeleteProjectDialog project={project} open={deleteOpen} onClose={() => setDeleteOpen(false)} onDeleted={onDeleted} />
    </div>
  );
}

export function ProjectCard({ project }: { project: Project }) {
  const assets = useAssets((s) => s.assets);
  const own = assets.filter((a) => a.projectId === project.id);
  // Prefer the chosen thumbnail, then a still image, then any video poster frame.
  const cover = own.find((a) => a.id === project.thumbnailAssetId) ?? own.find((a) => a.kind === "image" && a.poster) ?? own.find((a) => a.poster);
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-[var(--radius-panel)] border border-ink-800 bg-ink-900 transition-colors hover:border-ink-600">
      <Link href={`/projects/${project.id}`} className="absolute inset-0 z-0" aria-label={`Open ${project.name}`} />
      <div className="relative aspect-video border-b border-ink-800 bg-ink-850">
        {cover ? (
          <AssetThumb asset={cover} className="h-full" />
        ) : (
          <div className="grain absolute inset-0 flex items-end p-4">
            <span className="font-display text-[26px] italic leading-none text-ink-500">{project.name.slice(0, 1).toUpperCase()}</span>
          </div>
        )}
        <div className="absolute left-3 top-3"><StatusBadge status={project.status} /></div>
      </div>
      <div className="flex flex-1 items-start gap-2 p-4">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[14px] font-semibold text-ink-50">{project.name}</h3>
          <p className="mt-1 truncate text-[12px] text-ink-400">
            {formatLabel(project)} · {project.exportSettings.aspect}
            {project.niche && ` · ${project.niche}`}
          </p>
          <div className="mt-3 flex items-center gap-3 font-mono text-[10.5px] text-ink-500">
            <span>{own.length} asset{own.length === 1 ? "" : "s"}</span>
            <span>Edited {formatRelative(project.updatedAt)}</span>
          </div>
          {project.targetDate && <p className="mt-1 font-mono text-[10.5px] text-ink-500">Target {formatDate(project.targetDate)}</p>}
        </div>
        <div className="relative z-10">
          <ProjectMenu project={project} />
        </div>
      </div>
    </article>
  );
}
