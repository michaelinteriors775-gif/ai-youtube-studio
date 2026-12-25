"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { ArrowRight, Check, FolderPlus, Plug, Upload } from "lucide-react";
import { formatLabel, StatusBadge } from "@/components/projects/shared";
import { ButtonLink, Button, LoadError, Page, Panel, PanelHeader } from "@/components/ui";
import { AssetThumb } from "@/components/ui/media";
import { cx, formatBytes, formatDate, formatRelative, toIsoDate } from "@/lib/format";
import { PROJECT_STATUSES } from "@/lib/types";
import { useClientDate } from "@/lib/useClientDate";
import { useIntegrations } from "@/lib/useIntegrations";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { useUI } from "@/stores/ui";

const PHASES = [
  "Foundation",
  "Script & storyboard",
  "Voice",
  "Images",
  "Animation",
  "Video editor",
  "Thumbnails, audio, SEO",
  "YouTube",
  "Hardening",
];

function useGreeting(now: Date | null) {
  if (!now) return { greeting: "Welcome back", date: "" };
  const h = now.getHours();
  return {
    greeting: h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening",
    date: now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }),
  };
}

function Stat({ label, value, sub, href }: { label: string; value: string; sub?: string; href: string }) {
  return (
    <Link href={href} className="group rounded-[var(--radius-panel)] border border-ink-800 bg-ink-900 p-4 transition-colors hover:border-ink-600">
      <div className="text-[12px] text-ink-400">{label}</div>
      <div className="mt-2 font-mono text-[26px] leading-none tracking-tight text-ink-50">{value}</div>
      {sub && <div className="mt-2 text-[12px] text-ink-500 group-hover:text-ink-400">{sub}</div>}
    </Link>
  );
}

export function OverviewView() {
  const router = useRouter();
  const { projects, loaded, error } = useProjects();
  const assets = useAssets((s) => s.assets);
  const setNewProjectOpen = useUI((s) => s.setNewProjectOpen);
  const setImportRequested = useUI((s) => s.setImportRequested);
  const { providers } = useIntegrations();
  const now = useClientDate();
  const { greeting, date } = useGreeting(now);

  // Empty until mounted: the clock cannot be read during prerender.
  const today = now ? toIsoDate(now) : "9999-12-31";
  const active = projects.filter((p) => p.status !== "published");
  const upcoming = useMemo(
    () => projects.filter((p) => p.targetDate && p.targetDate >= today && p.status !== "published").sort((a, b) => a.targetDate!.localeCompare(b.targetDate!)).slice(0, 5),
    [projects, today],
  );
  const totalBytes = assets.reduce((s, a) => s + a.size, 0);
  const configured = providers?.filter((p) => p.configured).length ?? 0;
  const latest = projects[0];

  const importMedia = () => {
    setImportRequested(true);
    router.push("/assets");
  };

  const onboarding = [
    { done: projects.length > 0, label: "Create your first project", body: "A workspace for one video: notes, media, schedule and export settings.", action: <Button size="sm" variant="primary" icon={<FolderPlus className="size-3.5" />} onClick={() => setNewProjectOpen(true)}>New project</Button> },
    { done: assets.length > 0, label: "Import some media", body: "Footage, voiceovers, music or images. Analysed and stored locally.", action: <Button size="sm" icon={<Upload className="size-3.5" />} onClick={importMedia}>Import media</Button> },
    { done: configured > 0, label: "Connect an AI provider", body: "Optional. Powers Script Studio, Storyboard and the Assistant. Free and local options exist.", action: <ButtonLink size="sm" href="/settings#integrations" icon={<Plug className="size-3.5" />}>Integrations</ButtonLink> },
  ];
  const showOnboarding = loaded && onboarding.some((o) => !o.done);

  return (
    <Page>
      {/* Hero */}
      <section className="grain relative mb-6 overflow-hidden rounded-[var(--radius-panel)] border border-ink-800 bg-ink-900 px-6 py-8 sm:px-10 sm:py-10">
        <div className="absolute -right-24 -top-24 size-72 rounded-full bg-ember-500/10 blur-3xl" aria-hidden />
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-400" suppressHydrationWarning>{date || "\u00a0"}</p>
        <h1 className="mt-3 font-display text-[40px] italic leading-[1.05] text-ink-50 sm:text-[52px]">{greeting}.</h1>
        <p className="mt-3 max-w-xl text-[15px] text-ink-300">
          {!loaded
            ? "Opening your studio…"
            : projects.length === 0
              ? "Your studio is ready. Start a project and bring in your first media."
              : `${active.length} video${active.length === 1 ? "" : "s"} in progress${upcoming.length ? `, next one due ${formatDate(upcoming[0].targetDate)}` : ""}.`}
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button variant="primary" icon={<FolderPlus className="size-4" />} onClick={() => setNewProjectOpen(true)}>New project</Button>
          <Button icon={<Upload className="size-4" />} onClick={importMedia}>Import media</Button>
          {latest && <ButtonLink href={`/projects/${latest.id}`} variant="ghost" icon={<ArrowRight className="size-4" />}>Continue “{latest.name.length > 28 ? latest.name.slice(0, 28) + "…" : latest.name}”</ButtonLink>}
        </div>
      </section>

      {error && <div className="mb-6"><LoadError message={error} /></div>}

      {showOnboarding && (
        <Panel className="mb-6">
          <PanelHeader title="Get set up" description={`${onboarding.filter((o) => o.done).length} of ${onboarding.length} done`} />
          <ol className="grid divide-y divide-ink-800 md:grid-cols-3 md:divide-x md:divide-y-0">
            {onboarding.map((o, i) => (
              <li key={o.label} className="flex flex-col gap-3 p-5">
                <div className="flex items-center gap-2.5">
                  <span className={cx("flex size-6 items-center justify-center rounded-full border font-mono text-[11px]", o.done ? "border-sage-400 bg-sage-900 text-sage-400" : "border-ink-600 text-ink-400")}>
                    {o.done ? <Check className="size-3.5" /> : i + 1}
                  </span>
                  <span className={cx("text-[14px] font-medium", o.done ? "text-ink-400 line-through" : "text-ink-50")}>{o.label}</span>
                </div>
                <p className="text-[13px] text-ink-400">{o.body}</p>
                {!o.done && <div>{o.action}</div>}
              </li>
            ))}
          </ol>
        </Panel>
      )}

      {/* Stats — all from real local data */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Projects in progress" value={loaded ? String(active.length) : "—"} sub={`${projects.length} total`} href="/projects" />
        <Stat label="Media files" value={String(assets.length)} sub={formatBytes(totalBytes)} href="/assets" />
        <Stat label="Scheduled ahead" value={loaded && now ? String(projects.filter((p) => p.targetDate && p.targetDate >= today).length) : "—"} sub="with a target date" href="/calendar" />
        <Stat label="AI providers" value={providers ? `${configured}/${providers.length}` : "—"} sub="configured on server" href="/settings#integrations" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          {/* Production board */}
          <Panel>
            <PanelHeader title="Production board" description="Every project by stage." actions={<ButtonLink href="/projects" size="sm" variant="ghost">All projects</ButtonLink>} />
            <div className="grid grid-cols-2 gap-px bg-ink-800 sm:grid-cols-3 2xl:grid-cols-6">
              {PROJECT_STATUSES.map((s) => {
                const list = projects.filter((p) => p.status === s.id);
                return (
                  <div key={s.id} className="min-h-[140px] bg-ink-900 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <StatusBadge status={s.id} />
                      <span className="font-mono text-[11px] text-ink-500">{list.length}</span>
                    </div>
                    <ul className="space-y-1">
                      {list.slice(0, 5).map((p) => (
                        <li key={p.id}>
                          <Link href={`/projects/${p.id}`} className="block truncate rounded-md px-1.5 py-1 text-[12.5px] text-ink-200 hover:bg-ink-800 hover:text-ink-50">{p.name}</Link>
                        </li>
                      ))}
                      {list.length > 5 && <li className="px-1.5 text-[11.5px] text-ink-500">+{list.length - 5} more</li>}
                    </ul>
                  </div>
                );
              })}
            </div>
          </Panel>

          {/* Recent media */}
          <Panel>
            <PanelHeader title="Recent media" actions={<ButtonLink href="/assets" size="sm" variant="ghost">Library</ButtonLink>} />
            {assets.length === 0 ? (
              <p className="p-5 text-[13px] text-ink-400">No media yet. Imported files appear here.</p>
            ) : (
              <ul className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 lg:grid-cols-6">
                {assets.slice(0, 6).map((a) => (
                  <li key={a.id}>
                    <Link href="/assets" className="block overflow-hidden rounded-lg border border-ink-800 hover:border-ink-600">
                      <AssetThumb asset={a} className="aspect-video" />
                      <p className="truncate px-2 py-1.5 text-[11.5px] text-ink-300">{a.name}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel>
            <PanelHeader title="Coming up" actions={<ButtonLink href="/calendar" size="sm" variant="ghost">Calendar</ButtonLink>} />
            {upcoming.length === 0 ? (
              <p className="p-5 text-[13px] text-ink-400">No upcoming target dates. Set one on a project or plan from the calendar.</p>
            ) : (
              <ul className="divide-y divide-ink-800">
                {upcoming.map((p) => (
                  <li key={p.id}>
                    <Link href={`/projects/${p.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-ink-850">
                      <div className="w-12 shrink-0 text-center">
                        <div className="font-mono text-[10px] uppercase text-ink-500">{new Date(p.targetDate + "T00:00").toLocaleDateString(undefined, { month: "short" })}</div>
                        <div className="font-mono text-[18px] leading-tight text-ink-50">{Number(p.targetDate!.slice(8))}</div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] text-ink-100">{p.name}</p>
                        <p className="text-[11.5px] text-ink-500">{formatLabel(p)} · edited {formatRelative(p.updatedAt)}</p>
                      </div>
                      <StatusBadge status={p.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel>
            <PanelHeader title="Studio build" description="What is live now and what comes next." />
            <ol className="p-3">
              {PHASES.map((name, i) => {
                const n = i + 1;
                const current = n === 1;
                return (
                  <li key={name} className={cx("flex items-center gap-3 rounded-lg px-2 py-1.5 text-[13px]", current ? "bg-ink-850 text-ink-50" : "text-ink-400")}>
                    <span className={cx("font-mono text-[10.5px]", current ? "text-ember-400" : "text-ink-600")}>P{n}</span>
                    <span className="flex-1">{name}</span>
                    {current && <span className="font-mono text-[10px] uppercase tracking-wider text-ember-400">Live</span>}
                  </li>
                );
              })}
            </ol>
          </Panel>
        </div>
      </div>
    </Page>
  );
}
