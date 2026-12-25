"use client";

import Link from "next/link";
import { AlertTriangle, ArrowRight, CircleStop, Cpu, KeyRound, RotateCcw } from "lucide-react";
import { costLabel, StatusDot } from "@/components/settings/IntegrationsPanel";
import { Badge, Button, Select, Spinner } from "@/components/ui";
import type { TextProviderId } from "@/lib/ai/protocol";
import { useProviderPref, useTextProviders } from "@/lib/ai/useTextProviders";
import type { AiTaskState } from "@/lib/ai/useAiTask";
import { cx } from "@/lib/format";

const SHORT_NAMES: Record<string, string> = {
  anthropic: "Claude",
  "openai-compatible": "OpenAI-compatible",
  ollama: "Ollama",
};

/** Which provider and model AI actions will use; a picker when more than one is configured. */
export function ProviderPicker({ className }: { className?: string }) {
  const { configured, active, loading } = useTextProviders();
  const setPreferred = useProviderPref((s) => s.setPreferred);

  if (loading) {
    return (
      <span className={cx("inline-flex h-8 items-center gap-2 text-[12px] text-ink-400", className)}>
        <Spinner className="size-3.5" /> Checking AI…
      </span>
    );
  }
  if (!active) {
    return (
      <Link href="/settings#integrations" className={cx("inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#4a3a17] bg-amber-900 px-2.5 text-[12px] font-medium text-amber-400 hover:brightness-110", className)}>
        <KeyRound className="size-3.5" /> Set up an AI provider
      </Link>
    );
  }
  if (configured.length === 1) {
    return (
      <span title={`AI actions run on ${active.name}`} className={cx("inline-flex h-8 items-center gap-2 rounded-lg border border-ink-700 bg-ink-850 px-2.5 text-[12px] text-ink-200", className)}>
        <StatusDot ok />
        {SHORT_NAMES[active.id] ?? active.name}
        {active.model && <span className="font-mono text-[11px] text-ink-400">{active.model}</span>}
      </span>
    );
  }
  return (
    <label className={cx("inline-flex items-center gap-2 text-[12px] text-ink-300", className)}>
      <Cpu className="size-3.5 text-ink-400" aria-hidden />
      <span className="sr-only">AI provider</span>
      <Select value={active.id} onChange={(e) => setPreferred(e.target.value as TextProviderId)} className="h-8 w-auto max-w-64 text-[12.5px]">
        {configured.map((p) => (
          <option key={p.id} value={p.id}>
            {SHORT_NAMES[p.id] ?? p.name}
            {p.model ? ` · ${p.model}` : ""}
          </option>
        ))}
      </Select>
    </label>
  );
}

/** Shown in place of AI controls when no text provider is configured. Manual editing keeps working. */
export function AiSetupNotice({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { providers } = useTextProviders();
  return (
    <div className={cx("rounded-xl border border-[#4a3a17] bg-amber-900/60 p-4", className)}>
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-400" />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-amber-400">No text AI provider is configured</p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-ink-300">
            AI writing is switched off until the server has credentials for one provider. Everything you type is still saved, and you can write by hand meanwhile.
          </p>
          {!compact && providers.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {providers.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-200">
                  <span className="font-medium">{p.name}</span>
                  <Badge tone={costLabel[p.cost].tone}>{costLabel[p.cost].label}</Badge>
                  <span className="font-mono text-[11px] text-ink-400">{p.env.join(" + ")}</span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/settings#integrations" className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-medium text-amber-400 hover:underline">
            Setup instructions <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Running / error / truncated line for an AI task, with Stop and Retry. */
export function AiRunStatus({ state, onStop, onRetry, label = "Writing" }: { state: AiTaskState & { running: boolean }; onStop: () => void; onRetry?: () => void; label?: string }) {
  if (state.status === "running") {
    return (
      <div role="status" className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-300">
        <Spinner className="size-3.5 text-ember-400" />
        <span>
          {label}
          {state.meta ? ` with ${SHORT_NAMES[state.meta.provider] ?? state.meta.providerName}` : ""}…
        </span>
        {state.meta?.model && <span className="font-mono text-[11px] text-ink-500">{state.meta.model}</span>}
        <Button size="sm" variant="ghost" icon={<CircleStop className="size-3.5" />} onClick={onStop} className="ml-auto">
          Stop
        </Button>
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-start gap-2 rounded-lg border border-[#5a2224] bg-rose-900 px-3 py-2 text-[12.5px] text-rose-400">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
        <span className="min-w-0 flex-1">{state.error}</span>
        {state.errorCode === "not_configured" ? (
          <Link href="/settings#integrations" className="font-medium underline">
            Settings
          </Link>
        ) : (
          onRetry && (
            <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-medium hover:underline">
              <RotateCcw className="size-3" /> Retry
            </button>
          )
        )}
      </div>
    );
  }
  if (state.status === "stopped") {
    return <p className="text-[12px] text-ink-400">Stopped. Partial output is shown below; nothing was applied.</p>;
  }
  if (state.status === "done" && state.result?.stopReason === "length") {
    return (
      <p className="flex items-center gap-1.5 text-[12px] text-amber-400">
        <AlertTriangle className="size-3.5" /> The model hit its length limit, so the output may be cut off.
      </p>
    );
  }
  if (state.status === "done" && state.result) {
    const u = state.result.usage;
    return (
      <p className="font-mono text-[11px] text-ink-500">
        {SHORT_NAMES[state.result.provider] ?? state.result.providerName} · {state.result.model}
        {u?.outputTokens ? ` · ${u.inputTokens ?? "?"} in / ${u.outputTokens} out tokens` : ""}
      </p>
    );
  }
  return null;
}

export function useAiAvailable() {
  const { active, loading } = useTextProviders();
  return { available: !!active, loading };
}
