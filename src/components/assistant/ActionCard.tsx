"use client";

import { Check, CircleSlash, Wand2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui";
import { ACTION_LABELS, PROJECT_ACTIONS, type AssistantAction } from "@/lib/assistant/actions";
import { spokenWordCount } from "@/lib/docs";
import { cx, formatDate } from "@/lib/format";
import { PROJECT_STATUSES, VIDEO_FORMATS, type Project } from "@/lib/types";

interface Props {
  action: AssistantAction | null;
  raw: string;
  status: "applied" | "dismissed" | undefined;
  project: Project | null;
  disabled: boolean;
  onApply: () => Promise<void>;
  onDismiss: () => void;
}

export function ActionCard({ action, raw, status, project, disabled, onApply, onDismiss }: Props) {
  const [busy, setBusy] = useState(false);

  if (!action) {
    return (
      <div className="rounded-xl border border-ink-700 bg-ink-850 p-3 text-[12.5px] text-ink-400">
        <p className="font-medium text-ink-300">The assistant proposed an action the studio can’t run.</p>
        <pre className="mt-1.5 overflow-x-auto font-mono text-[11.5px] text-ink-500">{raw.slice(0, 400)}</pre>
      </div>
    );
  }

  const needsProject = PROJECT_ACTIONS.has(action.type);
  const blocked = needsProject && !project;

  return (
    <div className={cx("rounded-xl border p-3.5", status === "applied" ? "border-[#25402c] bg-sage-900/40" : status === "dismissed" ? "border-ink-800 opacity-70" : "border-ember-900 bg-ink-850")}>
      <div className="flex items-center gap-2">
        <Wand2 className="size-4 text-ember-400" />
        <span className="text-[13px] font-semibold text-ink-50">{ACTION_LABELS[action.type]}</span>
        {status === "applied" && (
          <span className="ml-auto inline-flex items-center gap-1 text-[12px] text-sage-400">
            <Check className="size-3.5" /> Applied
          </span>
        )}
        {status === "dismissed" && (
          <span className="ml-auto inline-flex items-center gap-1 text-[12px] text-ink-500">
            <CircleSlash className="size-3.5" /> Dismissed
          </span>
        )}
      </div>
      <div className="mt-2 text-[13px] text-ink-200">
        <Describe action={action} project={project} />
      </div>
      {!status && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            loading={busy}
            disabled={disabled || blocked || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onApply();
              } finally {
                setBusy(false);
              }
            }}
          >
            Apply
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onDismiss}>
            Dismiss
          </Button>
          {blocked && <span className="text-[12px] text-ink-400">Switch to a project conversation to apply this.</span>}
        </div>
      )}
    </div>
  );
}

function FromTo({ from, to }: { from: string; to: string }) {
  return (
    <p>
      <span className="text-ink-400">{from || "—"}</span> <span className="text-ink-500">→</span> <span className="font-medium text-ink-50">{to || "—"}</span>
    </p>
  );
}

function Preview({ text }: { text: string }) {
  return <div className="mt-1.5 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-ink-800 bg-ink-950/40 p-2.5 text-[12.5px] leading-5 text-ink-300">{text}</div>;
}

function Describe({ action, project }: { action: AssistantAction; project: Project | null }) {
  const status = (id: string) => PROJECT_STATUSES.find((s) => s.id === id)?.label ?? id;
  switch (action.type) {
    case "rename_project":
      return <FromTo from={project?.name ?? ""} to={action.name} />;
    case "set_status":
      return <FromTo from={project ? status(project.status) : ""} to={status(action.status)} />;
    case "set_target_date":
      return <FromTo from={project?.targetDate ? formatDate(project.targetDate) : "not set"} to={action.date ? formatDate(action.date) : "not set"} />;
    case "update_description":
      return <Preview text={action.description || "(empty)"} />;
    case "set_niche":
      return <FromTo from={project?.niche ?? ""} to={action.niche} />;
    case "append_notes":
      return (
        <>
          <p className="text-ink-400">Adds to the end of the project notes:</p>
          <Preview text={action.text} />
        </>
      );
    case "replace_script": {
      const before = project?.script ? spokenWordCount(project.script.text ?? "") : 0;
      return (
        <>
          <p className="text-ink-400">
            Replaces the current script ({before.toLocaleString()} words) with {spokenWordCount(action.text).toLocaleString()} words. The current version is saved to project history first.
          </p>
          <Preview text={action.text} />
        </>
      );
    }
    case "append_script":
      return (
        <>
          <p className="text-ink-400">Adds {spokenWordCount(action.text).toLocaleString()} words to the end of the script:</p>
          <Preview text={action.text} />
        </>
      );
    case "create_project":
      return (
        <p>
          <span className="font-medium text-ink-50">{action.name}</span>
          <span className="text-ink-400"> · {VIDEO_FORMATS.find((f) => f.id === action.format)?.label}</span>
          {action.niche && <span className="text-ink-400"> · {action.niche}</span>}
          {action.description && <span className="mt-1 block text-[12.5px] text-ink-400">{action.description}</span>}
        </p>
      );
  }
}
