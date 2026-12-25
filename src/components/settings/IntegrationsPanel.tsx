"use client";

import { useState } from "react";
import { ChevronDown, ExternalLink, RefreshCw } from "lucide-react";
import { Badge, Button, Panel, PanelHeader, Spinner } from "@/components/ui";
import { cx } from "@/lib/format";
import { useIntegrations, type ProviderStatus } from "@/lib/useIntegrations";

export const costLabel: Record<ProviderStatus["cost"], { label: string; tone: "sage" | "azure" | "amber" }> = {
  free: { label: "Free", tone: "sage" },
  local: { label: "Free · local", tone: "sage" },
  "free-tier": { label: "Free tier", tone: "azure" },
  paid: { label: "Paid API", tone: "amber" },
};

export function StatusDot({ ok }: { ok: boolean }) {
  return <span aria-hidden className={cx("inline-block size-2 rounded-full", ok ? "bg-sage-400 shadow-[0_0_0_3px_rgb(143_191_154/0.15)]" : "bg-ink-500")} />;
}

function ProviderRow({ p }: { p: ProviderStatus }) {
  const [open, setOpen] = useState(false);
  const cost = costLabel[p.cost];
  return (
    <li className="border-b border-ink-800 last:border-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-ink-850">
        <StatusDot ok={p.configured} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[14px] font-medium text-ink-50">{p.name}</span>
            <Badge tone={cost.tone}>{cost.label}</Badge>
            {p.capabilities.map((c) => <Badge key={c}>{c}</Badge>)}
          </div>
          <p className="mt-0.5 text-[12px] text-ink-400">{p.configured ? "Connected — keys are present on the server." : `Not configured · used from phase ${p.phase}`}</p>
        </div>
        <ChevronDown className={cx("size-4 text-ink-400 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="grid gap-5 px-5 pb-5 pl-10 md:grid-cols-2">
          <div>
            <h4 className="mb-2 font-mono text-[10.5px] uppercase tracking-[0.15em] text-ink-500">Unlocks</h4>
            <ul className="space-y-1 text-[13px] text-ink-300">{p.features.map((f) => <li key={f}>— {f}</li>)}</ul>
            <p className="mt-3 text-[12px] text-ink-400">{p.costNote}</p>
          </div>
          <div>
            <h4 className="mb-2 font-mono text-[10.5px] uppercase tracking-[0.15em] text-ink-500">Setup</h4>
            <ol className="list-decimal space-y-1 pl-4 text-[13px] text-ink-300">{p.setup.map((s) => <li key={s}>{s}</li>)}</ol>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {p.env.map((k) => (
                <code key={k} className={cx("rounded border px-1.5 py-0.5 font-mono text-[11px]", p.missing.includes(k) ? "border-[#5a2224] bg-rose-900 text-rose-400" : "border-[#25402c] bg-sage-900 text-sage-400")}>
                  {k}{p.missing.includes(k) ? " · missing" : " · set"}
                </code>
              ))}
              {p.optionalEnv.map((k) => <code key={k} className="rounded border border-ink-700 bg-ink-850 px-1.5 py-0.5 font-mono text-[11px] text-ink-400">{k} · optional</code>)}
            </div>
            <a href={p.docsUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[12px] text-ember-400 hover:text-ember-300">
              Provider docs <ExternalLink className="size-3" />
            </a>
          </div>
        </div>
      )}
    </li>
  );
}

export function IntegrationsPanel() {
  const { providers, error, loading, refresh, checkedAt } = useIntegrations();
  const configured = providers?.filter((p) => p.configured).length ?? 0;
  return (
    <Panel>
      <PanelHeader
        title="Integrations"
        description={
          providers
            ? `${configured} of ${providers.length} providers configured${checkedAt ? ` · checked ${new Date(checkedAt).toLocaleTimeString()}` : ""}`
            : "Checking the server environment…"
        }
        actions={<Button size="sm" variant="ghost" icon={loading ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" />} onClick={() => void refresh()} disabled={loading}>Re-check</Button>}
      />
      <div className="border-b border-ink-800 bg-ink-850/50 px-5 py-3 text-[12.5px] text-ink-400">
        API keys are read only on the server from environment variables (<code className="font-mono text-ink-300">.env.local</code> locally, Project Settings → Environment Variables on Vercel). This page shows whether each key is present — never its value. Restart the dev server after changing <code className="font-mono text-ink-300">.env.local</code>.
      </div>
      {error && <p role="alert" className="px-5 py-4 text-[13px] text-rose-400">{error}</p>}
      {providers && <ul>{providers.map((p) => <ProviderRow key={p.id} p={p} />)}</ul>}
      {!providers && !error && <div className="flex justify-center p-8"><Spinner className="text-ink-400" /></div>}
    </Panel>
  );
}
