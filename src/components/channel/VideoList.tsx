"use client";

import { AlertTriangle, ExternalLink, Film, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge, Button, EmptyState, Panel, PanelHeader, Spinner } from "@/components/ui";
import { formatDuration } from "@/lib/format";
import { yt } from "@/lib/youtube/client";
import { isoDurationSeconds, studioUrl, watchUrl } from "@/lib/youtube/model";
import type { VideoSummary } from "@/lib/youtube/protocol";
import { fmtCount } from "./Connection";

export function VisibilityBadge({ v }: { v: Pick<VideoSummary, "privacy" | "publishAt" | "uploadStatus" | "processing" | "failureReason" | "rejectionReason"> }) {
  if (v.uploadStatus === "failed" || v.uploadStatus === "rejected" || v.uploadStatus === "deleted") return <Badge tone="rose">{v.uploadStatus === "failed" ? "Processing failed" : v.uploadStatus === "rejected" ? "Rejected" : "Deleted"}</Badge>;
  const processing = v.processing === "processing" || (v.uploadStatus === "uploaded" && v.processing !== "succeeded");
  const visibility =
    v.privacy === "private" && v.publishAt ? (
      <Badge tone="amber">Scheduled {new Date(v.publishAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</Badge>
    ) : (
      <Badge tone={v.privacy === "public" ? "sage" : "neutral"}>{v.privacy === "public" ? "Public" : v.privacy === "unlisted" ? "Unlisted" : "Private"}</Badge>
    );
  return (
    <>
      {processing && <Badge tone="azure">Processing</Badge>}
      {visibility}
    </>
  );
}

export function VideoList() {
  const [videos, setVideos] = useState<VideoSummary[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (pageToken: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const page = await yt.videos(pageToken);
      setVideos((v) => (pageToken && v ? [...v, ...page.videos] : page.videos));
      setNext(page.nextPageToken);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your videos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    yt.videos()
      .then((page) => {
        if (cancelled) return;
        setVideos(page.videos);
        setNext(page.nextPageToken);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Couldn't load your videos."));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Panel>
      <PanelHeader
        title="Your uploads"
        description="Newest first, straight from YouTube. Each list costs 2 quota units."
        actions={
          <Button size="sm" variant="ghost" icon={<RefreshCw className="size-3.5" />} onClick={() => void load(null)} disabled={loading}>
            Refresh
          </Button>
        }
      />
      {error && (
        <p role="alert" className="flex gap-2 px-5 pt-4 text-[13px] text-amber-400">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
      {!videos && !error ? (
        <div className="flex h-40 items-center justify-center gap-2 text-[13px] text-ink-400">
          <Spinner /> Loading your videos…
        </div>
      ) : videos && videos.length === 0 ? (
        <EmptyState className="m-5" icon={<Film className="size-5" />} title="No uploads yet" description="Videos you upload from a project, or in YouTube Studio, appear here." />
      ) : (
        <ul className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-3">
          {videos?.map((v) => (
            <li key={v.id} className="overflow-hidden rounded-xl border border-ink-800 bg-ink-850">
              <div className="relative aspect-video bg-ink-900">
                {v.thumbnail && (
                  // eslint-disable-next-line @next/next/no-img-element -- remote thumbnail from YouTube
                  <img src={v.thumbnail} alt="" className="size-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
                )}
                {v.duration && <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1 font-mono text-[11px] text-white">{formatDuration(isoDurationSeconds(v.duration) ?? undefined)}</span>}
              </div>
              <div className="space-y-2 p-3">
                <p className="line-clamp-2 text-[13px] font-medium text-ink-100">{v.title || "(untitled)"}</p>
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-400">
                  <VisibilityBadge v={v} />
                  {v.views !== null && <span>{fmtCount(v.views)} views</span>}
                  {v.publishedAt && <span>{new Date(v.publishedAt).toLocaleDateString()}</span>}
                </div>
                <div className="flex gap-3 text-[12px]">
                  <a className="inline-flex items-center gap-1 text-ink-300 hover:text-ember-400" href={watchUrl(v.id)} target="_blank" rel="noreferrer">
                    Watch <ExternalLink className="size-3" />
                  </a>
                  <a className="inline-flex items-center gap-1 text-ink-300 hover:text-ember-400" href={studioUrl(v.id)} target="_blank" rel="noreferrer">
                    Edit in YouTube Studio <ExternalLink className="size-3" />
                  </a>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <div className="border-t border-ink-800 px-5 py-3">
          <Button size="sm" onClick={() => void load(next)} disabled={loading}>
            {loading ? "Loading…" : "Load more"}
          </Button>
        </div>
      )}
    </Panel>
  );
}
