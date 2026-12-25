import { Suspense } from "react";
import { ProjectWorkspace } from "@/components/projects/ProjectWorkspace";
import { Page } from "@/components/ui";

export default function ProjectPage({ params }: PageProps<"/projects/[id]">) {
  return (
    <Suspense fallback={<Page><div className="h-40 animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <ProjectWorkspace params={params} />
    </Suspense>
  );
}
