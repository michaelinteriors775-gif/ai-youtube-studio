"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, HardDrive, ShieldCheck, Trash2 } from "lucide-react";
import { Button, Dialog, Field, Input, Meter, Page, PageHeader, Panel, PanelHeader } from "@/components/ui";
import { clearAllData, requestPersistentStorage, storageEstimate } from "@/lib/db";
import { downloadBlob } from "@/lib/download";
import { formatBytes, toIsoDate } from "@/lib/format";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { IntegrationsPanel } from "./IntegrationsPanel";

function StoragePanel() {
  const assets = useAssets((s) => s.assets);
  const [est, setEst] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const [unsupported, setUnsupported] = useState(false);

  const refresh = useCallback(() => {
    storageEstimate().then((e) => (e ? setEst(e) : setUnsupported(true))).catch(() => setUnsupported(true));
  }, []);
  useEffect(refresh, [refresh, assets.length]);

  const byKind = useMemo(() => {
    const m = { video: 0, audio: 0, image: 0 };
    for (const a of assets) m[a.kind] += a.size;
    return m;
  }, [assets]);

  return (
    <Panel>
      <PanelHeader title="Storage" description="Projects and media are stored in this browser (IndexedDB). Nothing is uploaded." />
      <div className="space-y-5 p-5">
        {unsupported ? (
          <p className="text-[13px] text-ink-400">This browser does not report storage usage.</p>
        ) : (
          <div>
            <div className="mb-2 flex items-baseline justify-between">
              <span className="font-mono text-[22px] text-ink-50">{est ? formatBytes(est.usage) : "—"}</span>
              <span className="font-mono text-[12px] text-ink-400">{est ? `of ${formatBytes(est.quota)} available` : ""}</span>
            </div>
            <Meter value={est?.usage ?? 0} max={est?.quota || 1} label="Storage used" />
          </div>
        )}
        <dl className="grid grid-cols-3 gap-3">
          {(["video", "audio", "image"] as const).map((k) => (
            <div key={k} className="rounded-xl border border-ink-800 bg-ink-850 p-3">
              <dt className="text-[12px] capitalize text-ink-400">{k}</dt>
              <dd className="mt-1 font-mono text-[14px] text-ink-100">{formatBytes(byKind[k])}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-ink-800 p-3">
          {est?.persisted ? <ShieldCheck className="size-5 text-sage-400" /> : <HardDrive className="size-5 text-ink-400" />}
          <div className="min-w-0 flex-1 text-[13px]">
            <p className="font-medium text-ink-100">{est?.persisted ? "Persistent storage is on" : "Persistent storage is off"}</p>
            <p className="text-ink-400">{est?.persisted ? "The browser will not clear your media to free space." : "Under storage pressure the browser may evict data. Ask it to keep your files."}</p>
          </div>
          {!est?.persisted && (
            <Button
              size="sm"
              onClick={async () => {
                const ok = await requestPersistentStorage();
                toast(ok ? { tone: "success", title: "Persistent storage granted" } : { tone: "error", title: "The browser declined", description: "Browsers grant this more readily to sites you visit often or install as an app." });
                refresh();
              }}
            >
              Keep my files
            </Button>
          )}
        </div>
      </div>
    </Panel>
  );
}

function BackupPanel() {
  const projects = useProjects((s) => s.projects);
  const assets = useAssets((s) => s.assets);
  return (
    <Panel>
      <PanelHeader title="Backup" description="Export every project document as one JSON file. Media files are not included — download them from the Asset Library." />
      <div className="flex flex-wrap items-center gap-3 p-5">
        <Button
          icon={<Download className="size-4" />}
          disabled={!projects.length}
          onClick={() => {
            const payload = {
              kind: "kiln-studio/backup",
              exportedAt: new Date().toISOString(),
              projects,
              assets: assets.map(({ poster: _p, waveform: _w, ...meta }) => meta),
            };
            downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), `kiln-backup-${toIsoDate(new Date())}.json`);
          }}
        >
          Export all projects
        </Button>
        <span className="text-[12.5px] text-ink-400">{projects.length} project{projects.length === 1 ? "" : "s"} · restore individual projects from My Projects → Import project file.</span>
      </div>
    </Panel>
  );
}

function DangerPanel() {
  const loadProjects = useProjects((s) => s.load);
  const loadAssets = useAssets((s) => s.load);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Panel className="border-[#5a2224]/60">
      <PanelHeader title="Danger zone" />
      <div className="flex flex-wrap items-center justify-between gap-3 p-5">
        <p className="text-[13px] text-ink-300">Permanently delete all projects, revisions and media stored by Kiln Studio in this browser.</p>
        <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => { setTyped(""); setOpen(true); }}>Delete all local data</Button>
      </div>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title="Delete all local data?"
        description="Every project, revision and media file in this browser will be permanently removed. This cannot be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              loading={busy}
              disabled={typed !== "DELETE"}
              onClick={async () => {
                setBusy(true);
                try {
                  await clearAllData();
                  await Promise.all([loadProjects(), loadAssets()]);
                  toast({ tone: "success", title: "All local data deleted" });
                  setOpen(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Delete everything
            </Button>
          </>
        }
      >
        <Field label='Type "DELETE" to confirm' htmlFor="confirm-delete">
          <Input id="confirm-delete" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </Field>
      </Dialog>
    </Panel>
  );
}

export function SettingsView() {
  return (
    <Page className="max-w-[1100px]">
      <PageHeader eyebrow="System" title="Settings" description="Integrations, local storage and backups." />
      <div className="space-y-6">
        <div id="integrations" className="scroll-mt-20"><IntegrationsPanel /></div>
        <div id="storage" className="scroll-mt-20"><StoragePanel /></div>
        <BackupPanel />
        <DangerPanel />
      </div>
    </Page>
  );
}
