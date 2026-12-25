"use client";

import { illustratedCount } from "@/lib/images/scene";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, FolderPlus } from "lucide-react";
import { ProviderPicker } from "@/components/ai";
import { Button, EmptyState, LoadError, Page, PageHeader, Panel } from "@/components/ui";
import { getModule } from "@/config/modules";
import { spokenWordCount } from "@/lib/docs";
import { normalizeTimeline, timelineDuration } from "@/lib/editor/model";
import { formatDuration, formatRelative } from "@/lib/format";
import type { Project } from "@/lib/types";
import { useClientDate } from "@/lib/useClientDate";
import { useProjects } from "@/stores/projects";
import { useUI } from "@/stores/ui";
import { formatLabel, StatusBadge } from "./shared";

/** Landing page for project-scoped modules: choose which video to work on. */
export function ProjectPicker({ module, actions, children }: { module: "script" | "storyboard" | "voice" | "images" | "animation" | "editor" | "thumbnails" | "audio" | "seo" | "channel"; actions?: ReactNode; children?: ReactNode }) {
  const describe = module === "script" ? describeScript : module === "storyboard" ? describeStoryboard : module === "images" ? describeImages : module === "animation" ? describeAnimation : module === "editor" ? describeEdit : module === "thumbnails" ? describeThumbnail : module === "audio" ? describeSound : module === "seo" ? describeSeo : module === "channel" ? describePublish : describeNarration;
  const m = getModule(module);
  const { projects, loaded, error } = useProjects();
  const setNewProjectOpen = useUI((s) => s.setNewProjectOpen);
  const now = useClientDate();

  return (
    <Page>
      <PageHeader eyebrow={m.group} title={m.label} description={m.summary} actions={actions ?? <ProviderPicker />} />
      {error && <LoadError message={error} />}
      {!loaded ? (
        <div className="h-40 animate-pulse rounded-[var(--radius-panel)] bg-ink-900" />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<m.icon className="size-5" />}
          title="Start with a project"
          description={`${m.label} works inside a project, so scripts, scenes and media stay together.`}
          action={
            <Button variant="primary" icon={<FolderPlus className="size-4" />} onClick={() => setNewProjectOpen(true)}>
              New project
            </Button>
          }
        />
      ) : (
        <Panel>
          <div className="flex items-center justify-between border-b border-ink-800 px-5 py-3">
            <h2 className="text-[13px] font-medium text-ink-300">Choose a project</h2>
            <Button size="sm" variant="ghost" icon={<FolderPlus className="size-3.5" />} onClick={() => setNewProjectOpen(true)}>
              New project
            </Button>
          </div>
          <ul>
            {projects.map((p) => (
              <li key={p.id} className="border-b border-ink-800 last:border-0">
                <Link href={`${m.href}/${p.id}`} className="group flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 transition-colors hover:bg-ink-850">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[14px] font-medium text-ink-50">{p.name}</span>
                      <StatusBadge status={p.status} />
                    </div>
                    <p className="mt-0.5 text-[12.5px] text-ink-400">
                      {formatLabel(p)} · {describe(p)}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-ink-500">{now ? formatRelative(p.updatedAt, now.getTime()) : ""}</span>
                  <ArrowRight className="size-4 text-ink-500 transition-transform group-hover:translate-x-0.5 group-hover:text-ember-400" />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {children}
    </Page>
  );
}

export function describeScript(p: Project): string {
  const words = p.script ? spokenWordCount(p.script.text ?? "") : 0;
  return words ? `${words.toLocaleString()} words` : "No script yet";
}

export function describeStoryboard(p: Project): string {
  const n = p.storyboard?.scenes?.length ?? 0;
  return n ? `${n} scene${n === 1 ? "" : "s"}` : p.script?.text?.trim() ? "Script ready, no scenes yet" : "No script yet";
}

export function describeNarration(p: Project): string {
  const segs = p.narration?.segments ?? [];
  if (!segs.length) return p.script?.text?.trim() || p.storyboard?.scenes?.length ? "Not narrated yet" : "No script yet";
  const voiced = segs.filter((s) => s.take).length;
  return `${voiced} of ${segs.length} sentence${segs.length === 1 ? "" : "s"} voiced`;
}

export function describeImages(p: Project): string {
  const { illustrated, scenes } = illustratedCount(p);
  if (!scenes) return p.script?.text?.trim() ? "No storyboard scenes yet" : "No script yet";
  return `${illustrated} of ${scenes} scene${scenes === 1 ? "" : "s"} illustrated`;
}

export function describeAnimation(p: Project): string {
  const scenes = p.storyboard?.scenes ?? [];
  if (!scenes.length) return p.script?.text?.trim() ? "No storyboard scenes yet" : "No script yet";
  const clips = scenes.filter((s) => s.videoAssetId).length;
  return `${clips} of ${scenes.length} scene${scenes.length === 1 ? "" : "s"} animated`;
}

export function describeEdit(p: Project): string {
  const doc = normalizeTimeline(p.timeline);
  if (!doc || !doc.clips.length) return p.storyboard?.scenes?.length ? "Not assembled yet" : "Empty — no storyboard yet";
  return `${doc.clips.length} clip${doc.clips.length === 1 ? "" : "s"} · ${formatDuration(timelineDuration(doc))}`;
}

export function describeThumbnail(p: Project): string {
  if (p.thumbnailAssetId) return "Thumbnail chosen";
  return p.thumbnail ? "Design in progress" : "Not started";
}

/** Music and sound clips in the edit (audio not on the narration track). */
export function describeSound(p: Project): string {
  const doc = normalizeTimeline(p.timeline);
  if (!doc) return "No edit yet";
  const narration = new Set(doc.tracks.filter((t) => t.role === "narration").map((t) => t.id));
  const n = doc.clips.filter((c) => c.type === "audio" && !narration.has(c.trackId)).length;
  return n ? `${n} music or sound clip${n === 1 ? "" : "s"} in the edit` : "No music or sound in the edit";
}

export function describeSeo(p: Project): string {
  if (!p.seo) return "Not started";
  const parts = [p.seo.title.trim() ? "Title set" : "No title", `${p.seo.tags.length} tag${p.seo.tags.length === 1 ? "" : "s"}`];
  return parts.join(" · ");
}

export function describePublish(p: Project): string {
  const y = p.youtube;
  if (y?.videoId) {
    const s = y.settings;
    if (s.scheduleAt && Date.parse(s.scheduleAt) > (y.uploadedAt ?? 0)) return `On YouTube · scheduled ${new Date(s.scheduleAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
    return `On YouTube · ${s.privacy}`;
  }
  if (y?.pending) return "Upload paused — resume it";
  return "Not uploaded";
}
