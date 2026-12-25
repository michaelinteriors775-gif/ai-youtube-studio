"use client";

import { ArrowRight, BarChart3, Film, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { describePublish } from "@/components/projects/ProjectPicker";
import { StatusBadge } from "@/components/projects/shared";
import { LoadError, Page, PageHeader, Panel, PanelHeader, Spinner } from "@/components/ui";
import { getModule } from "@/config/modules";
import { cx } from "@/lib/format";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { useYouTube } from "@/stores/youtube";
import { AnalyticsPanel } from "./Analytics";
import { ChannelHeader, ConnectCard, SetupCard } from "./Connection";
import { StudioOnly } from "./StudioOnly";
import { VideoList } from "./VideoList";

type Tab = "publish" | "videos" | "analytics";

/** Shows the result of the Google redirect (?yt=connected or ?yt_error=…) once, then tidies the URL. */
export function useOAuthResult() {
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const err = p.get("yt_error");
    if (p.get("yt") === "connected") toast("YouTube channel connected.", "success");
    if (err) toast({ title: "YouTube wasn't connected", description: err, tone: "error" });
    if (err || p.has("yt")) {
      p.delete("yt");
      p.delete("yt_error");
      const q = p.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${q ? `?${q}` : ""}`);
      void useYouTube.getState().load(true);
    }
  }, []);
}

export function ChannelHome() {
  const m = getModule("channel");
  const { status, load, error } = useYouTube();
  const [tab, setTab] = useState<Tab>("publish");
  useOAuthResult();
  useEffect(() => {
    void load();
  }, [load]);

  const connected = !!status?.connected && !!status.channel;
  const tabs: { id: Tab; label: string; icon: typeof Film; off?: boolean }[] = [
    { id: "publish", label: "Publish a project", icon: Upload },
    { id: "videos", label: "Uploads", icon: Film },
    { id: "analytics", label: "Analytics", icon: BarChart3, off: !status?.scopes.analytics },
  ];

  return (
    <Page>
      <PageHeader eyebrow={m.group} title={m.label} description="Upload, schedule and track videos on your channel through YouTube's official API." />
      <div className="space-y-5">
        {error && <LoadError message={error} />}
        {!status ? (
          !error && (
            <div className="flex h-32 items-center justify-center gap-2 text-[13px] text-ink-400">
              <Spinner /> Checking the YouTube connection…
            </div>
          )
        ) : !status.configured ? (
          <SetupCard status={status} />
        ) : !connected ? (
          <ConnectCard status={status} />
        ) : (
          <>
            <ChannelHeader channel={status.channel!} status={status} />
            <div role="tablist" aria-label="Channel" className="flex gap-1 overflow-x-auto border-b border-ink-800">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={tab === t.id}
                  disabled={t.off}
                  onClick={() => setTab(t.id)}
                  className={cx("-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-[13px] transition-colors disabled:opacity-40", tab === t.id ? "border-ember-400 text-ink-50" : "border-transparent text-ink-400 hover:text-ink-200")}
                >
                  <t.icon className="size-3.5" />
                  {t.label}
                </button>
              ))}
            </div>
            <div role="tabpanel">
              {tab === "publish" && <PublishList />}
              {tab === "videos" && <VideoList />}
              {tab === "analytics" && <AnalyticsPanel />}
            </div>
          </>
        )}
        {status?.configured && <StudioOnly />}
      </div>
    </Page>
  );
}

function PublishList() {
  const { projects, loaded } = useProjects();
  return (
    <Panel>
      <PanelHeader title="Choose a project to publish" description="Uploads the project's exported video with the title, description and tags from YouTube SEO, and its thumbnail and captions." />
      {!loaded ? (
        <div className="h-24 animate-pulse bg-ink-900" />
      ) : projects.length === 0 ? (
        <p className="p-5 text-[13px] text-ink-400">No projects yet. Create one from My Projects.</p>
      ) : (
        <ul>
          {projects.map((p) => (
            <li key={p.id} className="border-t border-ink-800 first:border-0">
              <Link href={`/channel/${p.id}`} className="group flex items-center gap-4 px-5 py-3.5 hover:bg-ink-850">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[14px] font-medium text-ink-50">{p.name}</span>
                    <StatusBadge status={p.status} />
                  </div>
                  <p className="mt-0.5 text-[12.5px] text-ink-400">{describePublish(p)}</p>
                </div>
                <ArrowRight className="size-4 text-ink-500 group-hover:text-ember-400" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
