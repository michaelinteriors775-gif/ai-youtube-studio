"use client";

import { AlertTriangle, Copy, ExternalLink, KeyRound, LogOut, MonitorPlay, RefreshCw, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Dialog, Panel, PanelHeader } from "@/components/ui";
import type { ChannelInfo, StatusResponse } from "@/lib/youtube/protocol";
import { useYouTube } from "@/stores/youtube";
import { toast } from "@/stores/toasts";

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
export const fmtCount = (n: number | null) => (n === null ? "Hidden" : compact.format(n));

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied.", "success");
  } catch {
    toast("Clipboard access was blocked by the browser.", "error");
  }
}

/** What the studio asks Google for, in plain words. Shown before connecting. */
const PERMISSIONS = [
  { title: "Manage your YouTube videos", body: "Upload, set titles, descriptions, thumbnails, captions and visibility, and add videos to playlists. Nothing is deleted." },
  { title: "View your YouTube account", body: "Read your channel name, your uploads and their status." },
  { title: "View YouTube Analytics reports", body: "Views, watch time and subscribers for your own videos. Optional: untick it and the Analytics tab stays off." },
];

export function SetupCard({ status }: { status: StatusResponse }) {
  return (
    <Panel>
      <PanelHeader title="Set up YouTube access" description="The studio talks to YouTube through Google's official APIs using your own Google Cloud project. It's free within Google's daily quota." />
      <div className="space-y-5 p-5 text-[13px] text-ink-300">
        {status.problems.length > 0 && (
          <ul className="space-y-1 rounded-xl border border-ink-700 bg-ink-850 p-3">
            {status.problems.map((p) => (
              <li key={p} className="flex gap-2 text-amber-400">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        )}
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            In the{" "}
            <a className="text-ember-400 underline-offset-2 hover:underline" href="https://console.cloud.google.com/" target="_blank" rel="noreferrer">
              Google Cloud console
            </a>
            , create a project and enable <b>YouTube Data API v3</b> and <b>YouTube Analytics API</b>.
          </li>
          <li>Under Google Auth Platform, set up the consent screen. While it is in Testing, add your own Google account as a test user.</li>
          <li>
            Create an OAuth client of type <b>Web application</b> and add this authorised redirect URI exactly:
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg border border-ink-700 bg-ink-950 px-3 py-2 font-mono text-[12px] text-ink-100">{status.redirectUri}</code>
              <Button size="sm" icon={<Copy className="size-3.5" />} onClick={() => void copy(status.redirectUri)}>
                Copy
              </Button>
            </div>
          </li>
          <li>
            Set <code className="font-mono text-ink-100">GOOGLE_CLIENT_ID</code>, <code className="font-mono text-ink-100">GOOGLE_CLIENT_SECRET</code> and <code className="font-mono text-ink-100">AUTH_SECRET</code> (32+ random characters) in <code className="font-mono">.env.local</code> or your Vercel project, then restart.
          </li>
        </ol>
        <p className="text-[12.5px] text-ink-400">
          Google shows an &ldquo;unverified app&rdquo; warning until your consent screen is verified. For your own channel that&rsquo;s expected: you are the developer and the user. To let other people connect, Google requires verification of the YouTube scopes.
        </p>
      </div>
    </Panel>
  );
}

export function ConnectCard({ status, returnTo = "/channel" }: { status: StatusResponse; returnTo?: string }) {
  return (
    <Panel>
      <PanelHeader title="Connect your YouTube channel" description="You sign in on Google's own page. The studio never sees your password." />
      <div className="space-y-4 p-5">
        {status.error && (
          <p role="alert" className="flex gap-2 text-[13px] text-amber-400">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {status.error}
          </p>
        )}
        <div>
          <p className="mb-2 text-[12px] font-medium uppercase tracking-wide text-ink-500">Google will ask you to allow</p>
          <ul className="space-y-2">
            {PERMISSIONS.map((p) => (
              <li key={p.title} className="flex gap-3 text-[13px]">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-sage-400" />
                <span>
                  <span className="text-ink-100">{p.title}.</span> <span className="text-ink-400">{p.body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-[12.5px] text-ink-400">
          The connection is kept in an encrypted, browser-only cookie that page scripts can&rsquo;t read. Disconnect at any time here, or at myaccount.google.com/permissions.
        </p>
        {/* A plain link: the OAuth flow is a full-page navigation to Google. */}
        <a href={`/api/youtube/connect?return=${encodeURIComponent(returnTo)}`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-ember-500 px-4 text-[14px] font-medium text-ink-950 transition-colors hover:bg-ember-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ember-400">
          <KeyRound className="size-4" />
          Connect with Google
        </a>
      </div>
    </Panel>
  );
}

export function ChannelHeader({ channel, status }: { channel: ChannelInfo; status: StatusResponse }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const { disconnect, load, loading } = useYouTube();

  const doDisconnect = async () => {
    setBusy(true);
    try {
      const revoked = await disconnect();
      toast(revoked ? "Disconnected. Google access was revoked." : "Disconnected here. Google didn't confirm the revoke; remove access at myaccount.google.com/permissions to be sure.", revoked ? "success" : "neutral");
      setConfirm(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't disconnect.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-4 p-5">
        {channel.thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element -- remote avatar from YouTube
          <img src={channel.thumbnail} alt="" className="size-14 rounded-full border border-ink-700 object-cover" referrerPolicy="no-referrer" />
        ) : (
          <div className="grid size-14 place-items-center rounded-full bg-ink-800">
            <MonitorPlay className="size-6 text-ink-400" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-[18px] font-semibold text-ink-50">{channel.title}</h2>
            <Badge tone="sage">Connected</Badge>
          </div>
          <p className="mt-0.5 text-[13px] text-ink-400">
            {channel.handle ? `${channel.handle} · ` : ""}
            {fmtCount(channel.subscribers)} subscribers · {channel.videos.toLocaleString()} public video{channel.videos === 1 ? "" : "s"} · {compact.format(channel.views)} views
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`https://studio.youtube.com/channel/${encodeURIComponent(channel.id)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-ink-700 px-3 text-[13px] text-ink-200 hover:bg-ink-850">
            YouTube Studio <ExternalLink className="size-3.5" />
          </a>
          <Button size="md" variant="ghost" icon={<RefreshCw className="size-3.5" />} onClick={() => void load(true)} disabled={loading} aria-label="Refresh channel">
            Refresh
          </Button>
          <Button size="md" variant="ghost" icon={<LogOut className="size-3.5" />} onClick={() => setConfirm(true)}>
            Disconnect
          </Button>
        </div>
      </div>
      {(channel.longUploads === "eligible" || channel.longUploads === "disallowed" || !status.scopes.analytics || !status.scopes.manage) && (
        <ul className="space-y-1 border-t border-ink-800 px-5 py-3 text-[12.5px]">
          {channel.longUploads === "eligible" && (
            <li className="flex gap-2 text-amber-400">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              Videos longer than 15 minutes need a verified channel. Verify it at youtube.com/verify.
            </li>
          )}
          {channel.longUploads === "disallowed" && (
            <li className="flex gap-2 text-rose-400">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              This channel can&rsquo;t upload videos longer than 15 minutes.
            </li>
          )}
          {!status.scopes.manage && (
            <li className="flex gap-2 text-amber-400">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              Managing videos wasn&rsquo;t allowed, so uploading is off. Disconnect and connect again, leaving that box ticked.
            </li>
          )}
          {!status.scopes.analytics && (
            <li className="flex gap-2 text-ink-400">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              Analytics wasn&rsquo;t allowed, so the Analytics tab is off.
            </li>
          )}
        </ul>
      )}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Disconnect YouTube?"
        description="The studio asks Google to revoke its access and forgets the connection in this browser. Videos already on YouTube are not affected."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void doDisconnect()} disabled={busy}>
              {busy ? "Disconnecting…" : "Disconnect"}
            </Button>
          </>
        }
      />
    </Panel>
  );
}
