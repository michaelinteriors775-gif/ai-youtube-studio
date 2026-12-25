"use client";

import Link from "next/link";
import { ArrowLeft, FolderSearch } from "lucide-react";
import type { ReactNode } from "react";
import { ButtonLink, EmptyState, LoadError, Page } from "@/components/ui";
import type { Project } from "@/lib/types";
import { useProjects } from "@/stores/projects";

/** Resolves a project id for a project-scoped module page, with loading / missing states. */
export function ProjectScoped({ id, backHref, backLabel, children }: { id: string; backHref: string; backLabel: string; children: (project: Project) => ReactNode }) {
  const project = useProjects((s) => s.projects.find((p) => p.id === id));
  const loaded = useProjects((s) => s.loaded);
  const error = useProjects((s) => s.error);

  if (error) {
    return (
      <Page>
        <LoadError message={error} />
      </Page>
    );
  }
  if (!loaded) {
    return (
      <Page>
        <div className="h-10 w-64 animate-pulse rounded-lg bg-ink-900" />
        <div className="mt-6 h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" />
      </Page>
    );
  }
  if (!project) {
    return (
      <Page>
        <EmptyState
          icon={<FolderSearch className="size-5" />}
          title="Project not found"
          description="It may have been deleted, or it was created in another browser. Projects are stored in the browser where you made them."
          action={<ButtonLink href={backHref}>{backLabel}</ButtonLink>}
        />
      </Page>
    );
  }
  return <>{children(project)}</>;
}

export function BackToProject({ project }: { project: Project }) {
  return (
    <Link href={`/projects/${project.id}`} className="inline-flex max-w-full items-center gap-1.5 text-[12.5px] text-ink-400 transition-colors hover:text-ink-100">
      <ArrowLeft className="size-3.5 shrink-0" />
      <span className="truncate">{project.name}</span>
    </Link>
  );
}
