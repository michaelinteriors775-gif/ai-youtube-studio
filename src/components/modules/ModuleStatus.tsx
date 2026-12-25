"use client";

import Link from "next/link";
import { ArrowRight, CircleDashed, Leaf } from "lucide-react";
import { Badge, ButtonLink, Page, Panel, Spinner } from "@/components/ui";
import { costLabel, StatusDot } from "@/components/settings/IntegrationsPanel";
import { CURRENT_PHASE, getModule, type ModuleId } from "@/config/modules";
import { useIntegrations } from "@/lib/useIntegrations";

/**
 * Honest page for a module that is scheduled for a later phase: what it will
 * do, when it arrives, and which integrations it will use — with their live
 * configuration status. No mock UI pretending to work.
 */
export function ModuleStatus({ id }: { id: ModuleId }) {
  const m = getModule(id);
  const { providers, loading } = useIntegrations();
  const relevant = providers?.filter((p) => m.needs?.some((n) => p.capabilities.includes(n as never))) ?? [];
  const anyConfigured = relevant.some((p) => p.configured);

  return (
    <Page>
      <div className="grain relative overflow-hidden rounded-[var(--radius-panel)] border border-ink-800 bg-ink-900 p-6 sm:p-10">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="ember">Phase {m.phase}</Badge>
          <Badge>{m.group}</Badge>
          <span className="font-mono text-[11px] text-ink-500">Current build: phase {CURRENT_PHASE}</span>
        </div>
        <div className="mt-6 flex items-start gap-4">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-ink-700 bg-ink-850">
            <m.icon className="size-6 text-ember-400" />
          </div>
          <div>
            <h1 className="text-[28px] font-semibold tracking-tight text-ink-50 sm:text-[34px]">{m.label}</h1>
            <p className="mt-1 max-w-2xl text-[15px] text-ink-300">{m.summary}</p>
          </div>
        </div>
        <p className="mt-6 max-w-2xl text-[13.5px] leading-relaxed text-ink-400">
          This workspace is scheduled for <span className="text-ink-200">phase {m.phase}</span> of the build. It is not active yet, so nothing on this page generates or edits content.
          Projects and media you create now carry straight into it.
        </p>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel className="p-5">
          <h2 className="mb-3 font-mono text-[10.5px] uppercase tracking-[0.15em] text-ink-500">What it will do</h2>
          <ul className="space-y-2.5">
            {m.capabilities?.map((c) => (
              <li key={c} className="flex items-start gap-2.5 text-[14px] text-ink-200">
                <CircleDashed className="mt-0.5 size-4 shrink-0 text-ink-500" />
                {c}
              </li>
            ))}
          </ul>
          {m.freePath && (
            <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#25402c] bg-sage-900 p-3 text-[13px] text-sage-400">
              <Leaf className="mt-0.5 size-4 shrink-0" />
              <span>{m.freePath}</span>
            </div>
          )}
        </Panel>

        <Panel className="p-5">
          <h2 className="mb-3 font-mono text-[10.5px] uppercase tracking-[0.15em] text-ink-500">Integrations</h2>
          {!m.needs?.length ? (
            <p className="text-[14px] text-ink-300">No external service required — this module will run entirely in your browser.</p>
          ) : loading && !providers ? (
            <Spinner className="text-ink-400" />
          ) : (
            <>
              <p className="mb-3 text-[13px] text-ink-400">
                {anyConfigured ? "At least one compatible provider is already configured." : "Any one of these providers will power this module. None is configured yet."}
              </p>
              <ul className="divide-y divide-ink-800 rounded-xl border border-ink-800">
                {relevant.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-3.5 py-2.5">
                    <StatusDot ok={p.configured} />
                    <span className="flex-1 text-[13.5px] text-ink-100">{p.name}</span>
                    <Badge tone={costLabel[p.cost].tone}>{costLabel[p.cost].label}</Badge>
                  </li>
                ))}
              </ul>
              <Link href="/settings#integrations" className="mt-3 inline-flex items-center gap-1 text-[13px] text-ember-400 hover:text-ember-300">
                Set up providers <ArrowRight className="size-3.5" />
              </Link>
            </>
          )}
        </Panel>
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        <ButtonLink href="/projects" variant="secondary">Go to projects</ButtonLink>
        <ButtonLink href="/assets" variant="ghost">Open Asset Library</ButtonLink>
      </div>
    </Page>
  );
}
