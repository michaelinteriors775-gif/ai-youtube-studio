"use client";

import { useMemo, useRef, useState } from "react";
import { FileUp, FolderKanban, Plus, Search } from "lucide-react";
import { Button, EmptyState, Input, LoadError, Page, PageHeader, Select } from "@/components/ui";
import { cx } from "@/lib/format";
import { PROJECT_STATUSES, type ProjectStatus } from "@/lib/types";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { useUI } from "@/stores/ui";
import { ProjectCard } from "./shared";

type Sort = "updated" | "created" | "name" | "target";

export function ProjectsView() {
  const { projects, loaded, error, importProject } = useProjects();
  const setNewProjectOpen = useUI((s) => s.setNewProjectOpen);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ProjectStatus | "all">("all");
  const [sort, setSort] = useState<Sort>("updated");
  const fileRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: projects.length };
    for (const p of projects) c[p.status] = (c[p.status] ?? 0) + 1;
    return c;
  }, [projects]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = projects.filter(
      (p) => (status === "all" || p.status === status) && (!q || p.name.toLowerCase().includes(q) || p.niche.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)),
    );
    return [...list].sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "created") return b.createdAt - a.createdAt;
      if (sort === "target") return (a.targetDate ?? "9999").localeCompare(b.targetDate ?? "9999");
      return b.updatedAt - a.updatedAt;
    });
  }, [projects, query, status, sort]);

  async function onImport(file: File | undefined) {
    if (!file) return;
    try {
      const p = await importProject(JSON.parse(await file.text()));
      toast({ tone: "success", title: "Project imported", description: p.name });
    } catch (e) {
      toast({ tone: "error", title: "Import failed", description: e instanceof SyntaxError ? "The file is not valid JSON." : e instanceof Error ? e.message : undefined });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <Page>
      <PageHeader
        eyebrow="Workspace"
        title="My Projects"
        description="One workspace per video. Everything is saved in this browser automatically."
        actions={
          <>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => onImport(e.target.files?.[0])} />
            <Button icon={<FileUp className="size-4" />} onClick={() => fileRef.current?.click()}>Import project file</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setNewProjectOpen(true)}>New project</Button>
          </>
        }
      />

      {error && <LoadError message={error} />}

      {loaded && projects.length > 0 && (
        <div className="mb-5 flex flex-col gap-3 2xl:flex-row 2xl:items-center">
          <div role="tablist" aria-label="Filter by status" className="flex gap-1 overflow-x-auto rounded-xl border border-ink-800 bg-ink-900 p-1">
            {[{ id: "all" as const, label: "All" }, ...PROJECT_STATUSES].map((s) => (
              <button
                key={s.id}
                role="tab"
                aria-selected={status === s.id}
                onClick={() => setStatus(s.id)}
                className={cx("flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13px] transition-colors", status === s.id ? "bg-ink-800 text-ink-50" : "text-ink-400 hover:text-ink-200")}
              >
                {s.label}
                <span className="font-mono text-[10.5px] text-ink-500">{counts[s.id] ?? 0}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-1 gap-2 2xl:justify-end">
            <div className="relative flex-1 2xl:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-500" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects" aria-label="Search projects" className="pl-9" />
            </div>
            <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort" className="w-auto">
              <option value="updated">Last edited</option>
              <option value="created">Newest</option>
              <option value="name">Name</option>
              <option value="target">Target date</option>
            </Select>
          </div>
        </div>
      )}

      {!loaded ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" aria-busy>
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="aspect-[4/3.4] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" />)}
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="size-5" />}
          title="No projects yet"
          description="Create a project for your next video. Its script, scenes, media and exports will live together."
          action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setNewProjectOpen(true)}>Create your first project</Button>}
        />
      ) : visible.length === 0 ? (
        <EmptyState title="Nothing matches" description="Try a different search or status filter." action={<Button onClick={() => { setQuery(""); setStatus("all"); }}>Clear filters</Button>} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {visible.map((p) => <ProjectCard key={p.id} project={p} />)}
        </div>
      )}
    </Page>
  );
}
