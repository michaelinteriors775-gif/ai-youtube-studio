"use client";

import { AlertCircle, AlertTriangle, Check, CheckCircle2, ExternalLink, Pause, Play, RefreshCw, Upload, X } from "lucide-react";
import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BackToProject, ProjectScoped } from "@/components/projects/ProjectScoped";
import { Badge, Button, ButtonLink, Dialog, Field, Input, Meter, Page, Panel, PanelHeader, Select, Spinner } from "@/components/ui";
import { assetRepo } from "@/lib/db";
import { normalizeTimeline } from "@/lib/editor/model";
import { cx, formatBytes, formatDuration } from "@/lib/format";
import { buildDescription, creditLine, normalizeSeo, planChapters, usedAssets } from "@/lib/seo/model";
import type { Asset, Project, PublishSettings, YouTubeLink } from "@/lib/types";
import { captionsSrt } from "@/lib/youtube/captions";
import { sendFile, yt, YouTubeClientError, type UploadProgress } from "@/lib/youtube/client";
import { metaProblems, studioUrl, watchUrl } from "@/lib/youtube/model";
import { emptyLink, normalizeYouTube } from "@/lib/youtube/project";
import { LANGUAGES, QUOTA, THUMBNAIL_MAX_BYTES, type Category, type Playlist, type VideoDetail, type VideoMeta } from "@/lib/youtube/protocol";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { useLeaveWarning } from "@/lib/useLeaveWarning";
import { toast } from "@/stores/toasts";
import { useYouTube } from "@/stores/youtube";
import { AnalyticsPanel } from "./Analytics";
import { useOAuthResult } from "./ChannelHome";
import { ConnectCard, SetupCard } from "./Connection";
import { VisibilityBadge } from "./VideoList";

export function PublishEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectScoped id={id} backHref="/channel" backLabel="Back to Channel Manager">
      {(project) => <PublishShell key={project.id} project={project} />}
    </ProjectScoped>
  );
}

const LONG_VIDEO = 15 * 60;

/** Reads the latest copy from the store so long-running uploads never write stale data. */
async function saveLink(projectId: string, change: (l: YouTubeLink) => YouTubeLink, extra: Partial<Project> = {}) {
  const p = useProjects.getState().projects.find((x) => x.id === projectId);
  if (!p) return;
  await useProjects.getState().update(projectId, { ...extra, youtube: change(normalizeYouTube(p.youtube) ?? emptyLink()) });
}

type StepState = { state: "idle" | "running" | "done" | "error" | "skipped"; message?: string };
type Steps = { thumbnail: StepState; captions: StepState; playlist: StepState };
const IDLE: Steps = { thumbnail: { state: "idle" }, captions: { state: "idle" }, playlist: { state: "idle" } };

function localInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function PublishShell({ project }: { project: Project }) {
  const { status, load } = useYouTube();
  const allAssets = useAssets((s) => s.assets);
  const link = useMemo(() => normalizeYouTube(project.youtube) ?? emptyLink(), [project.youtube]);
  const s = link.settings;
  useOAuthResult();

  useEffect(() => {
    void load();
    if (!useAssets.getState().loaded) void useAssets.getState().load();
  }, [load]);

  const setSettings = useCallback((patch: Partial<PublishSettings>) => void saveLink(project.id, (l) => ({ ...l, settings: { ...l.settings, ...patch } })), [project.id]);

  // What gets uploaded: the project's videos, exports first.
  const videos = useMemo(
    () => allAssets.filter((a) => a.kind === "video" && a.projectId === project.id).sort((a, b) => Number(b.tags.includes("export")) - Number(a.tags.includes("export")) || b.createdAt - a.createdAt),
    [allAssets, project.id],
  );
  const assetId = s.assetId && videos.some((v) => v.id === s.assetId) ? s.assetId : (videos[0]?.id ?? null);
  const asset = videos.find((v) => v.id === assetId) ?? null;

  // Title, description and tags come from YouTube SEO, so there's one place to write them.
  const seo = useMemo(() => normalizeSeo(project.seo), [project.seo]);
  const timeline = useMemo(() => normalizeTimeline(project.timeline), [project.timeline]);
  const used = useMemo(() => usedAssets(timeline, allAssets), [timeline, allAssets]);
  const description = useMemo(() => {
    if (!seo) return "";
    const plan = planChapters(project, timeline, seo.chapterNames);
    return buildDescription(seo, plan, used.map(creditLine).filter((c): c is string => !!c));
  }, [seo, project, timeline, used]);
  const captions = useMemo(() => captionsSrt(timeline), [timeline]);
  // What the disclosure hint mentions: AI pictures, clips and voices actually in the edit.
  const aiKinds = [
    used.some((a) => a.kind === "image" && (a.tags.includes("ai-image") || a.license?.kind === "ai-generated")) && "images",
    used.some((a) => a.kind === "video" && (a.tags.includes("ai-video") || a.license?.kind === "ai-generated")) && "video clips",
    (used.some((a) => a.kind === "audio" && a.license?.kind === "ai-generated") || !!timeline?.clips.some((c) => c.type === "audio" && c.source.kind === "take")) && "voices or sounds",
  ].filter((x): x is string => !!x);

  const meta: VideoMeta = {
    title: seo?.title ?? "",
    description,
    tags: seo?.tags ?? [],
    categoryId: s.categoryId,
    defaultLanguage: s.language,
    defaultAudioLanguage: s.audioLanguage,
    privacy: s.scheduleAt ? "private" : s.privacy,
    publishAt: s.scheduleAt,
    madeForKids: s.madeForKids ?? false,
    syntheticMedia: s.syntheticMedia,
    license: s.license,
    embeddable: s.embeddable,
    publicStats: s.publicStats,
  };

  const connected = !!status?.connected && !!status.channel;
  const channel = status?.channel ?? null;

  if (!status) {
    return (
      <Page>
        <div className="flex h-40 items-center justify-center gap-2 text-[13px] text-ink-400">
          <Spinner /> Checking the YouTube connection…
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <BackToProject project={project} />
          <h1 className="mt-1 text-[24px] font-semibold tracking-tight text-ink-50">Publish to YouTube</h1>
          <p className="mt-1 text-[13px] text-ink-400">{project.name}</p>
        </div>
        <ButtonLink href="/channel" variant="ghost" size="sm">
          Channel Manager
        </ButtonLink>
      </div>
      {!status.configured ? (
        <SetupCard status={status} />
      ) : !connected ? (
        <ConnectCard status={status} returnTo={`/channel/${project.id}`} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-5">
            {link.videoId ? (
              <UploadedPanel project={project} link={link} meta={meta} channelId={channel!.id} captionsCount={captions.count} />
            ) : (
              <FilePanel videos={videos} asset={asset} onPick={(id) => setSettings({ assetId: id })} longUploads={channel!.longUploads} projectId={project.id} />
            )}
            <DetailsPanel project={project} meta={meta} hasSeo={!!seo} />
            <SettingsPanel s={s} set={setSettings} region={channel!.country ?? "US"} aiKinds={aiKinds} published={!!link.videoId} />
          </div>
          <div className="space-y-5">
            <ExtrasPanel project={project} s={s} set={setSettings} captionsCount={captions.count} />
            {!link.videoId && <UploadPanel project={project} link={link} asset={asset} meta={meta} canManage={status.scopes.manage} longUploads={channel!.longUploads} channelId={channel!.id} channelTitle={channel!.title} captionsSrt={captions.srt} />}
          </div>
        </div>
      )}
    </Page>
  );
}

/* ------------------------------------------------------------------ file */

function FilePanel({ videos, asset, onPick, longUploads, projectId }: { videos: Asset[]; asset: Asset | null; onPick: (id: string) => void; longUploads: string; projectId: string }) {
  const long = (asset?.duration ?? 0) > LONG_VIDEO;
  return (
    <Panel>
      <PanelHeader title="Video file" description="Usually the latest export from the Video Editor. Uploads go from this browser through the studio's server to YouTube, 4 MB at a time." />
      <div className="space-y-3 p-5">
        {videos.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-ink-700 p-4 text-[13px] text-ink-400">
            <span>This project has no video yet. Export the edit first.</span>
            <ButtonLink href={`/editor/${projectId}`} size="sm">
              Open the Video Editor
            </ButtonLink>
          </div>
        ) : (
          <Field label="File to upload" htmlFor="yt-file">
            <Select id="yt-file" value={asset?.id ?? ""} onChange={(e) => onPick(e.target.value)}>
              {videos.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.tags.includes("export") ? "Export · " : ""}
                  {v.name} · {formatDuration(v.duration)} · {v.width && v.height ? `${v.width}×${v.height} · ` : ""}
                  {formatBytes(v.size)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {asset && long && longUploads !== "allowed" && (
          <p className="flex gap-2 text-[12.5px] text-amber-400">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            This video is longer than 15 minutes. YouTube only accepts that from verified channels{longUploads === "eligible" ? "; verify yours at youtube.com/verify first" : ""}.
          </p>
        )}
      </div>
    </Panel>
  );
}

/* --------------------------------------------------------------- details */

function DetailsPanel({ project, meta, hasSeo }: { project: Project; meta: VideoMeta; hasSeo: boolean }) {
  const problems = metaProblems({ ...meta, publishAt: null });
  return (
    <Panel>
      <PanelHeader
        title="Title, description and tags"
        description="Taken from YouTube SEO, where they are checked against YouTube's limits."
        actions={
          <ButtonLink href={`/seo/${project.id}`} size="sm">
            Edit in YouTube SEO
          </ButtonLink>
        }
      />
      <div className="space-y-3 p-5 text-[13px]">
        {!hasSeo ? (
          <p className="text-amber-400">Write a title and description in YouTube SEO first.</p>
        ) : (
          <>
            <div>
              <p className="text-[11.5px] uppercase tracking-wide text-ink-500">Title</p>
              <p className="mt-0.5 text-[15px] text-ink-50">{meta.title || <span className="text-ink-500">No title yet</span>}</p>
            </div>
            <div>
              <p className="text-[11.5px] uppercase tracking-wide text-ink-500">Description · {meta.description.length.toLocaleString()} characters</p>
              <pre className="mt-1 max-h-44 overflow-auto whitespace-pre-wrap rounded-lg border border-ink-800 bg-ink-950 p-3 font-sans text-[12.5px] text-ink-300">{meta.description || "—"}</pre>
            </div>
            <div>
              <p className="text-[11.5px] uppercase tracking-wide text-ink-500">Tags</p>
              <p className="mt-1 flex flex-wrap gap-1">{meta.tags.length ? meta.tags.map((t) => <Badge key={t}>{t}</Badge>) : <span className="text-ink-500">None</span>}</p>
            </div>
          </>
        )}
        {hasSeo && problems.filter((p) => !p.startsWith("Choose a category")).map((p) => (
          <p key={p} className="flex gap-2 text-rose-400">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            {p}
          </p>
        ))}
      </div>
    </Panel>
  );
}

/* -------------------------------------------------------------- settings */

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cx("flex gap-3 text-[13px]", disabled && "opacity-50")}>
      <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-ember-500)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="text-ink-100">{label}</span>
        {hint && <span className="block text-[12px] text-ink-400">{hint}</span>}
      </span>
    </label>
  );
}

function SettingsPanel({ s, set, region, aiKinds, published }: { s: PublishSettings; set: (p: Partial<PublishSettings>) => void; region: string; aiKinds: string[]; published: boolean }) {
  const [cats, setCats] = useState<{ key: string; list: Category[] | null; error: string | null } | null>(null);
  const key = `${region}:${s.language}`;
  useEffect(() => {
    let cancelled = false;
    yt.categories(region, s.language.split("-")[0] || "en")
      .then((r) => !cancelled && setCats({ key, list: r.categories, error: null }))
      .catch((e) => !cancelled && setCats({ key, list: null, error: e instanceof Error ? e.message : "Couldn't load categories." }));
    return () => {
      cancelled = true;
    };
  }, [region, s.language, key]);
  const list = cats?.key === key ? cats.list : null;
  const mode = s.scheduleAt ? "scheduled" : s.privacy;

  return (
    <Panel>
      <PanelHeader title="Settings" description="Saved with the project. They apply to the upload and to later updates." />
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Visibility" htmlFor="yt-vis" hint={mode === "scheduled" ? "Uploaded as private; YouTube makes it public at this time." : mode === "public" ? "Everyone can watch as soon as processing finishes." : mode === "unlisted" ? "Only people with the link." : "Only you."}>
          <Select
            id="yt-vis"
            value={mode}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "scheduled") set({ privacy: "private", scheduleAt: new Date(Date.now() + 86_400_000).toISOString() });
              else set({ privacy: v as PublishSettings["privacy"], scheduleAt: null });
            }}
          >
            <option value="private">Private</option>
            <option value="unlisted">Unlisted</option>
            <option value="public">Public</option>
            <option value="scheduled">Scheduled</option>
          </Select>
        </Field>
        {mode === "scheduled" ? (
          <Field label="Goes public at (your time)" htmlFor="yt-at">
            <Input id="yt-at" type="datetime-local" value={localInput(s.scheduleAt)} onChange={(e) => e.target.value && set({ scheduleAt: new Date(e.target.value).toISOString() })} />
          </Field>
        ) : (
          <div />
        )}
        <Field label="Category" htmlFor="yt-cat" hint={cats?.key === key && cats.error ? cats.error : undefined}>
          <Select id="yt-cat" value={s.categoryId} onChange={(e) => set({ categoryId: e.target.value })} disabled={!list}>
            {!list && <option value={s.categoryId}>{cats?.error ? `Category ${s.categoryId}` : "Loading…"}</option>}
            {list?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Licence" htmlFor="yt-lic">
          <Select id="yt-lic" value={s.license} onChange={(e) => set({ license: e.target.value as PublishSettings["license"] })}>
            <option value="youtube">Standard YouTube licence</option>
            <option value="creativeCommon">Creative Commons – Attribution</option>
          </Select>
        </Field>
        <Field label="Title and description language" htmlFor="yt-lang">
          <Select id="yt-lang" value={s.language} onChange={(e) => set({ language: e.target.value })}>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Spoken language" htmlFor="yt-alang">
          <Select id="yt-alang" value={s.audioLanguage} onChange={(e) => set({ audioLanguage: e.target.value })}>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </Select>
        </Field>

        <fieldset className="sm:col-span-2">
          <legend className="text-[13px] font-medium text-ink-100">Is this video made for kids? (required)</legend>
          <p className="text-[12px] text-ink-400">YouTube requires every creator to answer this, under COPPA and similar laws. Made-for-kids videos lose comments, notifications and personalised ads.</p>
          <div className="mt-2 flex flex-wrap gap-4 text-[13px]">
            {[
              [false, "No, it's not made for kids"],
              [true, "Yes, it's made for kids"],
            ].map(([v, l]) => (
              <label key={String(v)} className="flex items-center gap-2">
                <input type="radio" name="yt-kids" className="accent-[var(--color-ember-500)]" checked={s.madeForKids === v} onChange={() => set({ madeForKids: v as boolean })} />
                {l as string}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="space-y-3 sm:col-span-2">
          <Toggle
            label="Contains altered or synthetic content"
            checked={s.syntheticMedia}
            onChange={(v) => set({ syntheticMedia: v })}
            hint={
              <>
                Tick this if the video shows realistic people, places or events that were made or changed with AI and could be mistaken for real. Animation, obvious fantasy and AI help with scripts don&rsquo;t need it.
                {aiKinds.length > 0 && <span className="mt-1 block text-amber-400">The edit uses AI-generated {aiKinds.join(", ")}. Decide whether any of it looks real.</span>}
              </>
            }
          />
          <Toggle label="Allow embedding" checked={s.embeddable} onChange={(v) => set({ embeddable: v })} />
          <Toggle label="Show the like count publicly" checked={s.publicStats} onChange={(v) => set({ publicStats: v })} />
          <Toggle label="Notify subscribers" hint={published ? "Only applies when uploading." : "Applies when the video becomes public."} checked={s.notify} onChange={(v) => set({ notify: v })} disabled={published} />
        </div>
      </div>
    </Panel>
  );
}

/* ---------------------------------------------------------------- extras */

function ExtrasPanel({ project, s, set, captionsCount }: { project: Project; s: PublishSettings; set: (p: Partial<PublishSettings>) => void; captionsCount: number }) {
  const thumb = useAssets((st) => st.assets.find((a) => a.id === project.thumbnailAssetId));
  const [lists, setLists] = useState<Playlist[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    yt.playlists()
      .then((r) => !cancelled && setLists(r.playlists))
      .catch((e) => !cancelled && setListError(e instanceof Error ? e.message : "Couldn't load playlists."));
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <Panel>
      <PanelHeader title="Thumbnail, captions, playlist" description="Sent right after the upload finishes." />
      <div className="space-y-4 p-5">
        <div className="space-y-2">
          <Toggle label="Set the custom thumbnail" checked={s.setThumbnail && !!thumb} onChange={(v) => set({ setThumbnail: v })} disabled={!thumb} hint={thumb ? `${thumb.width}×${thumb.height} · ${formatBytes(thumb.size)} · ${QUOTA.thumbnail} quota units` : undefined} />
          {thumb ? <ThumbPreview asset={thumb} /> : (
            <p className="text-[12px] text-ink-400">
              No exported thumbnail.{" "}
              <Link href={`/thumbnails/${project.id}`} className="text-ember-400 hover:underline">
                Make one in Thumbnail Studio
              </Link>
              .
            </p>
          )}
          {thumb && thumb.size > THUMBNAIL_MAX_BYTES && <p className="text-[12px] text-rose-400">Over 4 MB; export it at 1280×720 instead.</p>}
          <p className="text-[12px] text-ink-500">YouTube accepts custom thumbnails only from channels with phone verification.</p>
        </div>
        <Toggle
          label="Upload captions from the edit"
          checked={s.uploadCaptions && captionsCount > 0}
          disabled={captionsCount === 0}
          onChange={(v) => set({ uploadCaptions: v })}
          hint={captionsCount ? `${captionsCount} caption lines from the captions track, in the spoken language · ${QUOTA.captions} quota units` : "The edit has no captions track. Add one in the Video Editor."}
        />
        <Field label="Add to playlist" htmlFor="yt-pl" hint={listError ?? `${QUOTA.playlistItem} quota units`}>
          <Select id="yt-pl" value={s.playlistId ?? ""} onChange={(e) => set({ playlistId: e.target.value || null })} disabled={!lists}>
            <option value="">{lists ? "No playlist" : listError ? "Unavailable" : "Loading…"}</option>
            {lists?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} ({p.count})
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Panel>
  );
}

function ThumbPreview({ asset }: { asset: Asset }) {
  const [url, setUrl] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    let u: string | null = null;
    let cancelled = false;
    void assetRepo.getBlob(asset.id).then((b) => {
      if (!b || cancelled) return;
      u = URL.createObjectURL(b);
      setUrl({ id: asset.id, url: u });
    });
    return () => {
      cancelled = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [asset.id]);
  return url?.id === asset.id ? (
    // eslint-disable-next-line @next/next/no-img-element -- local blob
    <img src={url.url} alt="Project thumbnail" className="aspect-video w-full rounded-lg border border-ink-800 object-cover" />
  ) : (
    <div className="aspect-video w-full animate-pulse rounded-lg bg-ink-850" />
  );
}

/* ---------------------------------------------------------------- upload */

async function runExtras(project: Project, videoId: string, which: (keyof Steps)[], srt: string, onStep: (k: keyof Steps, st: StepState) => void) {
  const link = normalizeYouTube(useProjects.getState().projects.find((p) => p.id === project.id)?.youtube) ?? emptyLink();
  const s = link.settings;
  for (const k of which) {
    try {
      if (k === "thumbnail") {
        const id = useProjects.getState().projects.find((p) => p.id === project.id)?.thumbnailAssetId;
        if (!id) {
          onStep(k, { state: "skipped", message: "No thumbnail exported." });
          continue;
        }
        const blob = await assetRepo.getBlob(id);
        if (!blob) throw new Error("The thumbnail file is missing from this browser.");
        if (blob.size > THUMBNAIL_MAX_BYTES) throw new Error("The thumbnail is over 4 MB. Export it at 1280×720.");
        onStep(k, { state: "running" });
        await yt.thumbnail(videoId, blob.type === "image/png" ? blob : new Blob([blob], { type: blob.type || "image/jpeg" }));
        await saveLink(project.id, (l) => ({ ...l, thumbnailSetAt: Date.now(), thumbnailSetAssetId: id }));
      } else if (k === "captions") {
        if (!srt) {
          onStep(k, { state: "skipped", message: "No captions in the edit." });
          continue;
        }
        onStep(k, { state: "running" });
        const lang = LANGUAGES.find((l) => l.code === s.audioLanguage);
        await yt.captions(videoId, s.audioLanguage, lang ? lang.label : "", srt);
        await saveLink(project.id, (l) => ({ ...l, captionsAt: Date.now() }));
      } else if (k === "playlist") {
        if (!s.playlistId) {
          onStep(k, { state: "skipped" });
          continue;
        }
        onStep(k, { state: "running" });
        await yt.addToPlaylist(s.playlistId, videoId);
        await saveLink(project.id, (l) => ({ ...l, playlistAdded: s.playlistId }));
      }
      onStep(k, { state: "done" });
    } catch (e) {
      onStep(k, { state: "error", message: e instanceof Error ? e.message : "Failed." });
    }
  }
}

const STEP_LABEL: Record<keyof Steps, string> = { thumbnail: "Thumbnail", captions: "Captions", playlist: "Playlist" };

function StepList({ steps, onRetry }: { steps: Steps; onRetry?: (k: keyof Steps) => void }) {
  const shown = (Object.keys(steps) as (keyof Steps)[]).filter((k) => steps[k].state !== "idle");
  if (!shown.length) return null;
  return (
    <ul className="space-y-1.5 text-[12.5px]">
      {shown.map((k) => {
        const st = steps[k];
        return (
          <li key={k} className="flex items-start gap-2">
            {st.state === "running" ? <Spinner className="mt-0.5 size-3.5" /> : st.state === "done" ? <CheckCircle2 className="mt-0.5 size-3.5 text-sage-400" /> : st.state === "error" ? <AlertCircle className="mt-0.5 size-3.5 text-rose-400" /> : <X className="mt-0.5 size-3.5 text-ink-500" />}
            <span className="min-w-0 flex-1">
              <span className="text-ink-200">{STEP_LABEL[k]}</span>
              {st.state === "skipped" && <span className="text-ink-500"> · skipped{st.message ? ` (${st.message})` : ""}</span>}
              {st.state === "error" && <span className="block text-rose-400">{st.message}</span>}
            </span>
            {st.state === "error" && onRetry && (
              <Button size="sm" variant="ghost" onClick={() => onRetry(k)}>
                Retry
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

type Phase = "idle" | "starting" | "uploading" | "finishing" | "error";

function UploadPanel({ project, link, asset, meta, canManage, longUploads, channelId, channelTitle, captionsSrt: srt }: { project: Project; link: YouTubeLink; asset: Asset | null; meta: VideoMeta; canManage: boolean; longUploads: string; channelId: string; channelTitle: string; captionsSrt: string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const s = link.settings;
  const pending = link.pending;
  const busy = phase === "starting" || phase === "uploading" || phase === "finishing";

  useLeaveWarning(busy);
  useEffect(() => () => abort.current?.abort(), []);

  const problems = [
    ...(!canManage ? ["Managing videos wasn't allowed when you connected. Disconnect and connect again."] : []),
    ...(!asset && !pending ? ["Choose a video file."] : []),
    ...(s.madeForKids === null ? ["Say whether the video is made for kids."] : []),
    ...(asset && (asset.duration ?? 0) > LONG_VIDEO && longUploads !== "allowed" ? ["This channel can't upload videos over 15 minutes yet."] : []),
    ...metaProblems(meta),
  ];

  const run = async (resume: boolean) => {
    setConfirm(false);
    setError(null);
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      let handle: string;
      let blob: Blob | undefined;
      if (resume && pending) {
        blob = await assetRepo.getBlob(pending.assetId);
        if (!blob || blob.size !== pending.size) throw new Error("The file this upload started with is no longer in the library, so it can't be resumed. Discard it and upload again.");
        handle = pending.handle;
      } else {
        if (!asset) return;
        setPhase("starting");
        blob = await assetRepo.getBlob(asset.id);
        if (!blob) throw new Error("This video's file is missing from the browser's storage.");
        handle = (await yt.startUpload(meta, blob.size, blob.type || asset.mime || "video/mp4", s.notify)).handle;
        await saveLink(project.id, (l) => ({ ...l, pending: { handle, assetId: asset.id, size: blob!.size, channelId, startedAt: Date.now() } }));
      }
      setPhase("uploading");
      const video = await sendFile(handle, blob, setProgress, ctrl.signal);
      setPhase("finishing");
      // Queue the follow-up steps before saving: saving swaps this panel for the one that runs them.
      const which: (keyof Steps)[] = [];
      if (s.setThumbnail && project.thumbnailAssetId) which.push("thumbnail");
      if (s.uploadCaptions && srt) which.push("captions");
      if (s.playlistId) which.push("playlist");
      sessionStorage.setItem(`yt-extras:${video.id}`, JSON.stringify(which));
      const assetIdUsed = resume && pending ? pending.assetId : asset!.id;
      await saveLink(
        project.id,
        (l) => ({ ...l, pending: null, videoId: video.id, channelId, channelTitle, uploadedAssetId: assetIdUsed, uploadedAt: Date.now(), metaSyncedAt: Date.now(), syncedMeta: JSON.stringify(meta), thumbnailSetAt: null, captionsAt: null, playlistAdded: null }),
        {
          ...(meta.privacy !== "private" && !meta.publishAt ? { status: "published" as const } : {}),
          ...(meta.publishAt ? { targetDate: localInput(meta.publishAt).slice(0, 10) } : {}),
        },
      );
      toast(meta.publishAt ? "Uploaded and scheduled." : "Uploaded to YouTube. Processing has started.", "success");
      setPhase("idle");
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        setPhase("idle");
        toast("Upload paused. Resume it any time, even after a reload.", "neutral");
        return;
      }
      if (e instanceof YouTubeClientError && (e.code === "session_expired" || e.code === "bad_handle")) await saveLink(project.id, (l) => ({ ...l, pending: null }));
      setError(e instanceof Error ? e.message : "The upload failed.");
      setPhase("error");
    }
  };

  const pct = progress ? progress.sent / Math.max(1, progress.total) : pending ? 0 : 0;

  return (
    <Panel>
      <PanelHeader title="Upload" description={`To ${channelTitle}. Uses 1 of your 100 daily uploads.`} />
      <div className="space-y-4 p-5">
        {busy || progress ? (
          <div className="space-y-2">
            <Meter value={pct} label="Upload progress" />
            <p className="flex justify-between font-mono text-[12px] text-ink-400">
              <span>{phase === "starting" ? "Starting…" : phase === "finishing" ? "Finishing…" : progress ? `${formatBytes(progress.sent)} of ${formatBytes(progress.total)}` : ""}</span>
              <span>{progress && progress.rate > 0 && phase === "uploading" ? `${formatBytes(progress.rate)}/s` : ""}</span>
            </p>
            {progress?.retrying && <p className="text-[12px] text-amber-400">{progress.retrying}</p>}
          </div>
        ) : null}
        {pending && !busy && (
          <div className="rounded-xl border border-ink-700 bg-ink-850 p-3 text-[12.5px] text-ink-300">
            An upload of {formatBytes(pending.size)} was started {new Date(pending.startedAt).toLocaleString()} and hasn&rsquo;t finished. Resume continues where YouTube left off.
          </div>
        )}
        {error && (
          <p role="alert" className="flex gap-2 text-[13px] text-rose-400">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {error}
          </p>
        )}
        {!busy && problems.length > 0 && !pending && (
          <ul className="space-y-1 text-[12.5px] text-amber-400">
            {problems.map((p) => (
              <li key={p} className="flex gap-2">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {p}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          {busy ? (
            <Button icon={<Pause className="size-4" />} onClick={() => abort.current?.abort()} disabled={phase !== "uploading"}>
              Pause
            </Button>
          ) : pending ? (
            <>
              <Button variant="primary" icon={<Play className="size-4" />} onClick={() => void run(true)} disabled={!canManage}>
                Resume upload
              </Button>
              <Button variant="ghost" onClick={() => void saveLink(project.id, (l) => ({ ...l, pending: null })).then(() => setProgress(null))}>
                Discard
              </Button>
            </>
          ) : (
            <Button variant="primary" icon={<Upload className="size-4" />} disabled={problems.length > 0} onClick={() => setConfirm(true)}>
              Upload to YouTube
            </Button>
          )}
        </div>
        <p className="text-[12px] text-ink-500">Keep this tab open while uploading. If it closes, come back and press Resume.</p>
      </div>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Upload to YouTube?"
        description={`To your channel “${channelTitle}”.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant="primary" icon={<Upload className="size-4" />} onClick={() => void run(false)} data-autofocus>
              Upload
            </Button>
          </>
        }
      >
        <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 text-[13px]">
          <dt className="text-ink-500">File</dt>
          <dd className="text-ink-100">{asset ? `${asset.name} · ${formatBytes(asset.size)}` : "—"}</dd>
          <dt className="text-ink-500">Title</dt>
          <dd className="text-ink-100">{meta.title}</dd>
          <dt className="text-ink-500">Visibility</dt>
          <dd className={cx(meta.privacy === "public" && !meta.publishAt ? "text-amber-400" : "text-ink-100")}>
            {meta.publishAt ? `Private until ${new Date(meta.publishAt).toLocaleString()}, then public` : meta.privacy === "public" ? "Public — visible to everyone once processed" : meta.privacy === "unlisted" ? "Unlisted" : "Private"}
          </dd>
          <dt className="text-ink-500">Made for kids</dt>
          <dd className="text-ink-100">{meta.madeForKids ? "Yes" : "No"}</dd>
          <dt className="text-ink-500">Synthetic content</dt>
          <dd className="text-ink-100">{meta.syntheticMedia ? "Disclosed" : "Not disclosed"}</dd>
          <dt className="text-ink-500">Then</dt>
          <dd className="text-ink-100">{[s.setThumbnail && project.thumbnailAssetId && "set thumbnail", s.uploadCaptions && srt && "upload captions", s.playlistId && "add to playlist"].filter(Boolean).join(", ") || "nothing else"}</dd>
        </dl>
      </Dialog>
    </Panel>
  );
}

/* -------------------------------------------------------------- uploaded */

function UploadedPanel({ project, link, meta, channelId, captionsCount }: { project: Project; link: YouTubeLink; meta: VideoMeta; channelId: string; captionsCount: number }) {
  const videoId = link.videoId!;
  const [detail, setDetail] = useState<{ v: VideoDetail | null; error: string | null; missing: boolean } | null>(null);
  const [steps, setSteps] = useState<Steps>(IDLE);
  const [updating, setUpdating] = useState(false);
  const [forget, setForget] = useState(false);
  const otherChannel = !!link.channelId && link.channelId !== channelId;
  const timeline = useMemo(() => normalizeTimeline(project.timeline), [project.timeline]);
  const srt = useMemo(() => captionsSrt(timeline).srt, [timeline]);
  const analytics = useYouTube((s) => s.status?.scopes.analytics);

  const refresh = useCallback(async () => {
    try {
      setDetail({ v: await yt.video(videoId), error: null, missing: false });
    } catch (e) {
      setDetail({ v: null, error: e instanceof Error ? e.message : "Couldn't read the video.", missing: e instanceof YouTubeClientError && e.status === 404 });
    }
  }, [videoId]);

  useEffect(() => {
    if (otherChannel) return;
    let cancelled = false;
    yt.video(videoId)
      .then((v) => !cancelled && setDetail({ v, error: null, missing: false }))
      .catch((e) => !cancelled && setDetail({ v: null, error: e instanceof Error ? e.message : "Couldn't read the video.", missing: e instanceof YouTubeClientError && e.status === 404 }));
    // Follow-up steps queued by a just-finished upload.
    const key = `yt-extras:${videoId}`;
    const queued = sessionStorage.getItem(key);
    if (queued) {
      sessionStorage.removeItem(key);
      const which = JSON.parse(queued) as (keyof Steps)[];
      if (which.length) void runExtras(project, videoId, which, srt, (k, st) => !cancelled && setSteps((p) => ({ ...p, [k]: st })));
    }
    return () => {
      cancelled = true;
    };
  }, [videoId, otherChannel]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll while YouTube is still processing.
  const processing = detail?.v && (detail.v.processing === "processing" || (detail.v.uploadStatus === "uploaded" && detail.v.processing !== "succeeded" && detail.v.processing !== "failed"));
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [processing, refresh]);

  const doExtras = (which: (keyof Steps)[]) => void runExtras(project, videoId, which, srt, (k, st) => setSteps((p) => ({ ...p, [k]: st })));

  const update = async () => {
    const problems = metaProblems(meta);
    const already = !!detail?.v?.publishedAt;
    const m = already && meta.publishAt ? { ...meta, publishAt: null, privacy: detail!.v!.privacy } : meta;
    if (problems.length && !(already && meta.publishAt)) {
      toast(problems[0], "error");
      return;
    }
    setUpdating(true);
    try {
      await yt.update(videoId, m);
      await saveLink(project.id, (l) => ({ ...l, metaSyncedAt: Date.now(), syncedMeta: JSON.stringify(m) }), m.publishAt ? { targetDate: localInput(m.publishAt).slice(0, 10) } : {});
      toast("Details updated on YouTube.", "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "The update failed.", "error");
    } finally {
      setUpdating(false);
    }
  };

  const changedSince = !!link.syncedMeta && link.syncedMeta !== JSON.stringify(meta);
  const v = detail?.v;
  const thumbOutdated = !!project.thumbnailAssetId && link.thumbnailSetAssetId !== project.thumbnailAssetId;

  return (
    <Panel>
      <PanelHeader
        title="On YouTube"
        description={link.uploadedAt ? `Uploaded ${new Date(link.uploadedAt).toLocaleString()}${link.channelTitle ? ` to ${link.channelTitle}` : ""}.` : undefined}
        actions={
          !otherChannel && (
            <Button size="sm" variant="ghost" icon={<RefreshCw className="size-3.5" />} onClick={() => void refresh()}>
              Refresh
            </Button>
          )
        }
      />
      <div className="space-y-4 p-5">
        {otherChannel ? (
          <p className="flex gap-2 text-[13px] text-amber-400">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            This video was uploaded to {link.channelTitle ?? "another channel"}. Connect that channel to update it.
          </p>
        ) : !detail ? (
          <div className="flex items-center gap-2 text-[13px] text-ink-400">
            <Spinner /> Reading the video from YouTube…
          </div>
        ) : detail.error ? (
          <p role="alert" className="flex gap-2 text-[13px] text-amber-400">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {detail.error}
          </p>
        ) : v ? (
          <div className="flex flex-wrap items-start gap-4">
            {v.thumbnail && (
              // eslint-disable-next-line @next/next/no-img-element -- remote thumbnail from YouTube
              <img src={v.thumbnail} alt="" className="aspect-video w-48 rounded-lg border border-ink-800 object-cover" referrerPolicy="no-referrer" />
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-[15px] font-medium text-ink-50">{v.title}</p>
              <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-400">
                <VisibilityBadge v={v} />
                {v.processing === "processing" && <span>YouTube is processing the video; this page checks every 15 seconds.</span>}
                {v.failureReason && <span className="text-rose-400">Failed: {v.failureReason}</span>}
                {v.rejectionReason && <span className="text-rose-400">Rejected: {v.rejectionReason}</span>}
                {v.views !== null && <span>{v.views.toLocaleString()} views</span>}
              </div>
              <div className="flex flex-wrap gap-3 text-[12.5px]">
                <a href={watchUrl(videoId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ink-300 hover:text-ember-400">
                  Watch <ExternalLink className="size-3" />
                </a>
                <a href={studioUrl(videoId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ink-300 hover:text-ember-400">
                  Edit in YouTube Studio <ExternalLink className="size-3" />
                </a>
              </div>
            </div>
          </div>
        ) : null}

        <StepList steps={steps} onRetry={(k) => doExtras([k])} />

        {!otherChannel && !detail?.missing && (
          <div className="space-y-2 border-t border-ink-800 pt-4">
            {changedSince && <p className="text-[12.5px] text-amber-400">The SEO text or settings changed since they were last sent to YouTube.</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant={changedSince ? "primary" : "secondary"} icon={<Upload className="size-3.5" />} onClick={() => void update()} disabled={updating}>
                {updating ? "Updating…" : "Update details on YouTube"}
              </Button>
              {project.thumbnailAssetId && (
                <Button icon={link.thumbnailSetAt && !thumbOutdated ? <Check className="size-3.5" /> : undefined} onClick={() => doExtras(["thumbnail"])}>
                  {link.thumbnailSetAt ? (thumbOutdated ? "Replace thumbnail" : "Thumbnail set · send again") : "Set thumbnail"}
                </Button>
              )}
              {captionsCount > 0 && <Button onClick={() => doExtras(["captions"])}>{link.captionsAt ? "Upload captions again" : "Upload captions"}</Button>}
              {link.settings.playlistId && link.playlistAdded !== link.settings.playlistId && <Button onClick={() => doExtras(["playlist"])}>Add to playlist</Button>}
            </div>
            <p className="text-[12px] text-ink-500">
              Updating costs {QUOTA.update} quota units; thumbnails {QUOTA.thumbnail}; captions {QUOTA.captions}. A video&rsquo;s file can&rsquo;t be replaced; upload a new video instead.
            </p>
          </div>
        )}
        <div className="flex justify-end">
          <Button size="sm" variant="ghost" onClick={() => setForget(true)}>
            Forget this upload
          </Button>
        </div>
      </div>
      {analytics && v && v.privacy !== "private" && (
        <div className="border-t border-ink-800">
          <AnalyticsPanel videoId={videoId} compact />
        </div>
      )}
      <Dialog
        open={forget}
        onClose={() => setForget(false)}
        title="Forget this upload?"
        description="The project stops linking to this video so you can upload a new one. The video stays on YouTube; delete it in YouTube Studio if you want it gone."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setForget(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setForget(false);
                void saveLink(project.id, (l) => ({ ...emptyLink(), settings: l.settings }));
              }}
            >
              Forget
            </Button>
          </>
        }
      />
    </Panel>
  );
}
