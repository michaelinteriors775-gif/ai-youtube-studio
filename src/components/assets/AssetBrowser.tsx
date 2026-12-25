"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FolderInput, Library, Search, Trash2, Upload, X } from "lucide-react";
import { Button, Dialog, EmptyState, Input, Select } from "@/components/ui";
import { cx, formatBytes } from "@/lib/format";
import type { Asset, AssetKind } from "@/lib/types";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { useUI } from "@/stores/ui";
import { AssetGrid } from "./AssetGrid";
import { AssetInspector } from "./AssetInspector";
import { ImportDropzone, ImportQueue, type DropzoneHandle } from "./ImportDropzone";

/** Items drawn at once in the grid; more appear with "Show more". */
const PAGE_SIZE = 120;

type KindFilter = AssetKind | "all";
type Sort = "newest" | "oldest" | "name" | "size";

/**
 * Library browser. With `projectId`, shows and imports into that project only.
 */
export function AssetBrowser({ projectId, compact = false }: { projectId?: string; compact?: boolean }) {
  const { assets, loaded, remove, update } = useAssets();
  const projects = useProjects((s) => s.projects);
  const importRequested = useUI((s) => s.importRequested);
  const setImportRequested = useUI((s) => s.setImportRequested);
  const dropRef = useRef<DropzoneHandle>(null);

  const [kind, setKind] = useState<KindFilter>("all");
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [lastClicked, setLastClicked] = useState<string | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState("");

  // "Import media" from the command palette / overview.
  useEffect(() => {
    if (importRequested && !projectId) {
      setImportRequested(false);
      dropRef.current?.open();
    }
  }, [importRequested, projectId, setImportRequested]);

  const projectName = useMemo(() => {
    const map = new Map(projects.map((p) => [p.id, p.name]));
    return (id: string | null) => (id ? map.get(id) ?? null : null);
  }, [projects]);

  const scoped = useMemo(() => (projectId ? assets.filter((a) => a.projectId === projectId) : assets), [assets, projectId]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = scoped.filter((a) => {
      if (kind !== "all" && a.kind !== kind) return false;
      if (!projectId && projectFilter !== "all") {
        if (projectFilter === "none" ? a.projectId !== null : a.projectId !== projectFilter) return false;
      }
      if (q && !a.name.toLowerCase().includes(q) && !a.tags.some((t) => t.includes(q))) return false;
      return true;
    });
    return [...list].sort((a, b) =>
      sort === "oldest" ? a.createdAt - b.createdAt : sort === "name" ? a.name.localeCompare(b.name) : sort === "size" ? b.size - a.size : b.createdAt - a.createdAt,
    );
  }, [scoped, kind, projectFilter, query, sort, projectId]);

  // Large libraries are drawn a page at a time; a change of filter starts again from the first page.
  const filterKey = `${projectId}|${kind}|${projectFilter}|${query}|${sort}`;
  const [paging, setPaging] = useState({ key: filterKey, count: PAGE_SIZE });
  const shownCount = paging.key === filterKey ? paging.count : PAGE_SIZE;
  const shown = useMemo(() => visible.slice(0, shownCount), [visible, shownCount]);

  const counts = useMemo(() => {
    const c = { all: scoped.length, video: 0, audio: 0, image: 0 } as Record<KindFilter, number>;
    for (const a of scoped) c[a.kind]++;
    return c;
  }, [scoped]);
  const totalSize = useMemo(() => scoped.reduce((s, a) => s + a.size, 0), [scoped]);

  const active = activeId ? assets.find((a) => a.id === activeId) ?? null : null;

  function toggleSelect(a: Asset, range: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (range && lastClicked) {
        const ids = visible.map((x) => x.id);
        const [s, e] = [ids.indexOf(lastClicked), ids.indexOf(a.id)].sort((x, y) => x - y);
        if (s >= 0) ids.slice(s, e + 1).forEach((id) => next.add(id));
      } else if (next.has(a.id)) next.delete(a.id);
      else next.add(a.id);
      return next;
    });
    setLastClicked(a.id);
  }

  // Keyboard: Escape clears selection / closes inspector; Delete opens bulk delete.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        if (selected.size) setSelected(new Set());
        else setActiveId(null);
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selected.size) setConfirmBulkDelete(true);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && visible.length) {
        e.preventDefault();
        setSelected(new Set(visible.map((a) => a.id)));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, visible]);

  return (
    <ImportDropzone ref={dropRef} projectId={projectId ?? null}>
      <div className="flex gap-5">
        <div className="@container min-w-0 flex-1">
          <ImportQueue />

          {/* Toolbar */}
          <div className="mb-4 flex flex-col gap-3 @3xl:flex-row @3xl:items-center">
            <div role="tablist" aria-label="Filter by type" className="flex gap-1 overflow-x-auto rounded-xl border border-ink-800 bg-ink-900 p-1">
              {(["all", "video", "audio", "image"] as const).map((k) => (
                <button
                  key={k}
                  role="tab"
                  aria-selected={kind === k}
                  onClick={() => setKind(k)}
                  className={cx("flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13px] capitalize transition-colors", kind === k ? "bg-ink-800 text-ink-50" : "text-ink-400 hover:text-ink-200")}
                >
                  {k === "all" ? "All media" : k}
                  <span className="font-mono text-[10.5px] text-ink-500">{counts[k]}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-1 flex-wrap gap-2 @3xl:justify-end">
              <div className="relative min-w-[180px] flex-1 @3xl:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-500" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search names and tags" aria-label="Search assets" className="pl-9" />
              </div>
              {!projectId && (
                <Select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="Filter by project" className="w-auto max-w-[200px]">
                  <option value="all">All projects</option>
                  <option value="none">Unassigned</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              )}
              <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort" className="w-auto">
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="name">Name</option>
                <option value="size">Largest</option>
              </Select>
              <Button variant="primary" icon={<Upload className="size-4" />} onClick={() => dropRef.current?.open()}>Import</Button>
            </div>
          </div>

          {/* Selection bar */}
          {selected.size > 0 && (
            <div className="sticky top-14 z-20 mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-ember-600/40 bg-ink-850 px-3 py-2 lg:top-2">
              <span className="text-[13px] font-medium text-ink-100">{selected.size} selected</span>
              <button type="button" className="text-[12px] text-ink-400 hover:text-ink-100" onClick={() => setSelected(new Set(visible.map((a) => a.id)))}>Select all {visible.length}</button>
              <div className="ml-auto flex gap-2">
                <Button size="sm" icon={<FolderInput className="size-3.5" />} onClick={() => { setAssignTarget(projectId ?? ""); setAssignOpen(true); }}>Move to project</Button>
                <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={() => setConfirmBulkDelete(true)}>Delete</Button>
                <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => setSelected(new Set())}>Clear</Button>
              </div>
            </div>
          )}

          {!loaded ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5" aria-busy>
              {Array.from({ length: 8 }).map((_, i) => <div key={i} className="aspect-[4/3.6] animate-pulse rounded-xl bg-ink-900" />)}
            </div>
          ) : scoped.length === 0 ? (
            <EmptyState
              className={compact ? "py-10" : undefined}
              icon={<Library className="size-5" />}
              title={projectId ? "No media in this project yet" : "Your library is empty"}
              description="Drag video, audio or image files here, or choose files. They are analysed and stored in this browser — nothing is uploaded."
              action={<Button variant="primary" icon={<Upload className="size-4" />} onClick={() => dropRef.current?.open()}>Choose files</Button>}
            />
          ) : visible.length === 0 ? (
            <EmptyState title="Nothing matches" description="Try a different search or filter." action={<Button onClick={() => { setQuery(""); setKind("all"); setProjectFilter("all"); }}>Clear filters</Button>} />
          ) : (
            <>
              <AssetGrid
                assets={shown}
                selected={selected}
                activeId={activeId}
                onOpen={(a) => setActiveId(a.id)}
                onToggleSelect={toggleSelect}
                projectName={projectId ? undefined : projectName}
              />
              {shown.length < visible.length && (
                <div className="mt-4 flex justify-center">
                  <Button onClick={() => setPaging({ key: filterKey, count: shownCount + PAGE_SIZE })}>
                    Show more ({(visible.length - shown.length).toLocaleString()} left)
                  </Button>
                </div>
              )}
              <p className="mt-4 font-mono text-[11px] text-ink-500">
                {shown.length < visible.length ? `${shown.length} shown, ` : ""}{visible.length} of {scoped.length} items · {formatBytes(totalSize)} total · Shift-click to select a range · Ctrl+A selects all
              </p>
            </>
          )}
        </div>

        {/* Inspector: side column on large screens, overlay on small */}
        {active && (
          <>
            <div className={cx("fixed inset-0 z-40 bg-black/60", !compact && "xl:hidden")} onClick={() => setActiveId(null)} />
            <div className={cx("fixed inset-y-0 right-0 z-50 w-[min(380px,100vw)] border-l border-ink-800 bg-ink-900", !compact && "xl:sticky xl:top-4 xl:z-auto xl:h-[calc(100dvh-2rem)] xl:w-[340px] xl:shrink-0 xl:rounded-[var(--radius-panel)] xl:border")}>
              <AssetInspector key={active.id} asset={active} onClose={() => setActiveId(null)} onDeleted={() => setActiveId(null)} />
            </div>
          </>
        )}
      </div>

      <Dialog
        open={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        size="sm"
        title={`Delete ${selected.size} item${selected.size === 1 ? "" : "s"}?`}
        description="These files will be permanently removed from this browser's storage, and from any scene, character or thumbnail that uses them. Editor timelines that use them show them as missing. This cannot be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmBulkDelete(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={async () => {
                const ids = [...selected];
                await remove(ids);
                if (activeId && ids.includes(activeId)) setActiveId(null);
                setSelected(new Set());
                setConfirmBulkDelete(false);
                toast({ tone: "success", title: `Deleted ${ids.length} item${ids.length === 1 ? "" : "s"}` });
              }}
            >
              Delete permanently
            </Button>
          </>
        }
      />

      <Dialog
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        size="sm"
        title="Move to project"
        description={`Assign ${selected.size} item${selected.size === 1 ? "" : "s"} to a project workspace.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAssignOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={async () => {
                const target = assignTarget || null;
                await Promise.all([...selected].map((id) => update(id, { projectId: target })));
                setAssignOpen(false);
                setSelected(new Set());
                toast({ tone: "success", title: target ? `Moved to ${projectName(target)}` : "Unassigned from project" });
              }}
            >
              Move
            </Button>
          </>
        }
      >
        <Select value={assignTarget} onChange={(e) => setAssignTarget(e.target.value)} aria-label="Target project">
          <option value="">Unassigned</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </Dialog>
    </ImportDropzone>
  );
}
