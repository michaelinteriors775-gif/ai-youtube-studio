"use client";

import Link from "next/link";
import { use, useCallback, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, Copy, Download, History, LayoutPanelTop, PenLine, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { AiRunStatus, AiSetupNotice, ProviderPicker, useAiAvailable } from "@/components/ai";
import { BackToProject, ProjectScoped } from "@/components/projects/ProjectScoped";
import { StatusBadge } from "@/components/projects/shared";
import { Badge, Button, Input, Page, Panel, Textarea } from "@/components/ui";
import type { TransformMode } from "@/lib/ai/protocol";
import { useAiTask } from "@/lib/ai/useAiTask";
import { normalizeScript, spokenWordCount } from "@/lib/docs";
import { downloadBlob, safeFilename } from "@/lib/download";
import { cx, formatDuration } from "@/lib/format";
import type { Project, ScriptDoc } from "@/lib/types";
import { useDocDraft, type SaveState } from "@/lib/useDocDraft";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { ScriptSettingsPanel } from "./ScriptSettingsPanel";
import { ScriptTools } from "./ScriptTools";

export function ScriptStudio({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectScoped id={id} backHref="/script" backLabel="Choose another project">
      {(project) => <ScriptStudioInner key={project.id} project={project} />}
    </ProjectScoped>
  );
}

const TRANSFORMS: { mode: TransformMode; label: string }[] = [
  { mode: "rewrite", label: "Rewrite" },
  { mode: "expand", label: "Expand" },
  { mode: "shorten", label: "Shorten" },
  { mode: "simplify", label: "Simplify" },
  { mode: "punchier", label: "Punchier" },
  { mode: "tone", label: "Apply tone" },
];

type Review =
  | { kind: "generate" }
  | { kind: "transform"; mode: TransformMode; start: number; end: number; original: string; whole: boolean };

export function useScriptDraft(project: Project) {
  const updateProject = useProjects((s) => s.update);
  const external = useMemo(() => normalizeScript(project.script, project), [project]);
  const persist = useCallback((doc: ScriptDoc) => updateProject(project.id, { script: doc }), [project.id, updateProject]);
  return useDocDraft(external, persist);
}

function ScriptStudioInner({ project }: { project: Project }) {
  const { doc, update, flush, saveState } = useScriptDraft(project);
  const updateProject = useProjects((s) => s.update);
  const snapshot = useProjects((s) => s.snapshot);
  const { available } = useAiAvailable();
  const ai = useAiTask();
  const [review, setReview] = useState<Review | null>(null);
  const [direction, setDirection] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [sel, setSel] = useState({ start: 0, end: 0 });

  const words = spokenWordCount(doc.text);
  const targetWords = Math.round(doc.settings.durationMin * doc.settings.wordsPerMinute);
  const runtimeSec = Math.round((words / doc.settings.wordsPerMinute) * 60);
  const hasSelection = sel.end > sel.start;
  const brief = { name: project.name, niche: project.niche, description: project.description };

  const trackSelection = () => {
    const el = editor.current;
    if (el) setSel({ start: el.selectionStart, end: el.selectionEnd });
  };

  const generate = () => {
    const notes = [doc.writerNotes.trim(), doc.useResearch && doc.research.trim() ? `Research brief:\n${doc.research.trim()}` : ""].filter(Boolean).join("\n\n");
    setReview({ kind: "generate" });
    void ai.run("script.generate", { brief, settings: doc.settings, topic: doc.topic || project.name, structure: doc.structure, notes });
  };

  const transform = (mode: TransformMode) => {
    const whole = !hasSelection;
    const start = whole ? 0 : sel.start;
    const end = whole ? doc.text.length : sel.end;
    const original = doc.text.slice(start, end);
    if (!original.trim()) return;
    // Context: the text around the passage, so the edit fits.
    const context = whole ? "" : `${doc.text.slice(Math.max(0, start - 4000), start)}\n[…passage being edited…]\n${doc.text.slice(end, end + 4000)}`;
    setReview({ kind: "transform", mode, start, end, original, whole });
    void ai.run("script.transform", { settings: doc.settings, mode, text: original, context, instruction: direction });
  };

  const closeReview = () => {
    ai.reset();
    setReview(null);
  };

  const applyGenerated = async (how: "replace" | "append") => {
    const text = ai.text.trim();
    if (!text) return;
    if (how === "replace" && doc.text.trim()) {
      await flush();
      await snapshot(project.id, "Before AI script");
    }
    update((d) => ({ ...d, text: how === "append" && d.text.trim() ? `${d.text.replace(/\s+$/, "")}\n\n${text}\n` : `${text}\n` }), { immediate: true });
    toast(how === "replace" && doc.text.trim() ? "Script replaced. The previous version is in project history." : "Script added.", "success");
    closeReview();
  };

  const applyTransform = (how: "replace" | "below") => {
    if (review?.kind !== "transform") return;
    const suggestion = ai.text.trim();
    if (!suggestion) return;
    let { start, end } = review;
    if (doc.text.slice(start, end) !== review.original) {
      const at = doc.text.indexOf(review.original);
      if (at < 0) {
        toast("The original passage was edited since the request. Copy the suggestion instead.", "error");
        return;
      }
      start = at;
      end = at + review.original.length;
    }
    update(
      (d) =>
        how === "replace"
          ? { ...d, text: d.text.slice(0, start) + suggestion + d.text.slice(end) }
          : { ...d, text: `${d.text.slice(0, end)}\n\n${suggestion}\n${d.text.slice(end)}` },
      { immediate: true },
    );
    toast(how === "replace" ? "Passage replaced." : "Suggestion inserted below the passage.", "success");
    closeReview();
  };

  const download = () => {
    const header = `${project.name}\n${"=".repeat(Math.min(60, project.name.length))}\n\n`;
    downloadBlob(new Blob([header + doc.text], { type: "text/plain;charset=utf-8" }), `${safeFilename(project.name)}-script.txt`);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(doc.text);
      toast("Script copied.", "success");
    } catch {
      toast("Clipboard access was blocked by the browser.", "error");
    }
  };

  const saveSnapshot = async () => {
    await flush();
    await snapshot(project.id, "Script checkpoint");
    toast("Checkpoint saved to project history.", "success");
  };

  const settingsPanel = <ScriptSettingsPanel doc={doc} onChange={(fn) => update(fn)} />;

  return (
    <Page className="max-w-[1600px]">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-5">
        <div className="min-w-0">
          <BackToProject project={project} />
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] font-semibold tracking-tight text-ink-50">Script Studio</h1>
            <StatusBadge status={project.status} />
            <SaveIndicator state={saveState} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {project.status === "idea" && doc.text.trim() && (
            <Button size="sm" variant="ghost" onClick={() => void updateProject(project.id, { status: "scripting" }).then(() => toast("Status set to Scripting.", "success"))}>
              Mark as Scripting
            </Button>
          )}
          <Link href={`/storyboard/${project.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] text-ink-200 hover:bg-ink-800">
            <LayoutPanelTop className="size-3.5" /> Storyboard <ArrowRight className="size-3.5" />
          </Link>
          <ProviderPicker />
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[300px_minmax(0,1fr)] 2xl:grid-cols-[300px_minmax(0,1fr)_400px]">
        {/* Settings: sidebar on wide screens, collapsible above the editor otherwise. */}
        <aside className="hidden xl:block">
          <Panel className="sticky top-4 max-h-[calc(100dvh-2rem)] overflow-y-auto p-4">
            <h2 className="mb-4 font-mono text-[10.5px] uppercase tracking-[0.15em] text-ink-500">Brief</h2>
            {settingsPanel}
          </Panel>
        </aside>

        <div className="min-w-0 space-y-5">
          <div className="xl:hidden">
            <Button variant="secondary" size="sm" icon={<SlidersHorizontal className="size-3.5" />} aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)}>
              {showSettings ? "Hide brief" : "Brief & settings"}
            </Button>
            {showSettings && <Panel className="mt-3 p-4">{settingsPanel}</Panel>}
          </div>

          {!available && <AiSetupNotice />}

          {review && (
            <ReviewPanel
              review={review}
              ai={ai}
              editorHasText={!!doc.text.trim()}
              onClose={closeReview}
              onRetry={() => (review.kind === "generate" ? generate() : transform(review.mode))}
              onApplyGenerated={(how) => void applyGenerated(how)}
              onApplyTransform={applyTransform}
            />
          )}

          <Panel>
            <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-4 py-3">
              <Button variant="primary" size="sm" icon={<Sparkles className="size-3.5" />} disabled={!available || ai.running || !(doc.topic.trim() || project.name.trim())} onClick={generate}>
                {doc.text.trim() ? "Generate new draft" : "Generate script"}
              </Button>
              <span className="mx-1 hidden h-5 w-px bg-ink-700 sm:block" aria-hidden />
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label={hasSelection ? "Edit selection with AI" : "Edit whole script with AI"}>
                {TRANSFORMS.map((t) => (
                  <Button key={t.mode} size="sm" variant="ghost" disabled={!available || ai.running || !doc.text.trim()} onClick={() => transform(t.mode)}>
                    {t.label}
                  </Button>
                ))}
              </div>
              <Badge tone={hasSelection ? "ember" : "neutral"} className="ml-auto">
                {hasSelection ? `${(sel.end - sel.start).toLocaleString()} chars selected` : "Whole script"}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-4 py-2">
              <label className="sr-only" htmlFor="script-direction">
                Extra direction for AI edits
              </label>
              <Input id="script-direction" value={direction} onChange={(e) => setDirection(e.target.value)} placeholder="Optional direction for edits, e.g. “add a joke”, “more suspense”" className="h-8 min-w-0 flex-1 text-[13px]" />
            </div>
            <Textarea
              ref={editor}
              aria-label="Script"
              value={doc.text}
              spellCheck
              onChange={(e) => {
                update((d) => ({ ...d, text: e.target.value }));
                setSel({ start: e.target.selectionStart, end: e.target.selectionEnd });
              }}
              onSelect={trackSelection}
              onBlur={() => void flush()}
              placeholder={`Write your script here, or fill in the brief and press Generate script.\n\nTips:\n## Section headings and [VISUAL: …] cues are not counted as spoken words.\nSelect a passage, then use Rewrite / Expand / Shorten to edit just that part.`}
              className="min-h-[62vh] rounded-none border-0 bg-transparent px-5 py-4 text-[15px] leading-7 hover:border-0 focus:border-0"
            />
            <footer className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-ink-800 px-4 py-2.5 text-[12px] text-ink-400">
              <span>
                <span className="font-mono text-ink-200">{words.toLocaleString()}</span> spoken words
              </span>
              <span>
                ≈ <span className="font-mono text-ink-200">{formatDuration(runtimeSec)}</span> of {formatDuration(Math.round(doc.settings.durationMin * 60))} target
              </span>
              <RuntimeMeter words={words} target={targetWords} />
              <span className="ml-auto flex items-center gap-1">
                <Button size="sm" variant="ghost" icon={<History className="size-3.5" />} onClick={() => void saveSnapshot()} disabled={!doc.text.trim()}>
                  Checkpoint
                </Button>
                <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => void copy()} disabled={!doc.text.trim()}>
                  Copy
                </Button>
                <Button size="sm" variant="ghost" icon={<Download className="size-3.5" />} onClick={download} disabled={!doc.text.trim()}>
                  .txt
                </Button>
              </span>
            </footer>
          </Panel>
        </div>

        <div className="min-w-0 xl:col-span-2 2xl:col-span-1">
          <ScriptTools project={project} doc={doc} update={update} available={available} />
        </div>
      </div>
    </Page>
  );
}

function RuntimeMeter({ words, target }: { words: number; target: number }) {
  if (!target) return null;
  const ratio = words / target;
  const tone = ratio > 1.15 ? "bg-amber-400" : ratio >= 0.85 ? "bg-sage-400" : "bg-ink-500";
  return (
    <span className="flex items-center gap-2" title={`${Math.round(ratio * 100)}% of target length`}>
      <span className="h-1.5 w-24 overflow-hidden rounded-full bg-ink-800">
        <span className={cx("block h-full rounded-full", tone)} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </span>
      <span className="font-mono">{Math.round(ratio * 100)}%</span>
    </span>
  );
}

export function SaveIndicator({ state }: { state: SaveState }) {
  const label = { saved: "Saved", dirty: "Unsaved", saving: "Saving…", error: "Save failed — retrying on next edit" }[state];
  return (
    <span aria-live="polite" className={cx("inline-flex items-center gap-1 font-mono text-[11px]", state === "error" ? "text-rose-400" : "text-ink-500")}>
      {state === "saved" && <Check className="size-3" />}
      {label}
    </span>
  );
}

function ReviewPanel({
  review,
  ai,
  editorHasText,
  onClose,
  onRetry,
  onApplyGenerated,
  onApplyTransform,
}: {
  review: Review;
  ai: ReturnType<typeof useAiTask>;
  editorHasText: boolean;
  onClose: () => void;
  onRetry: () => void;
  onApplyGenerated: (how: "replace" | "append") => void;
  onApplyTransform: (how: "replace" | "below") => void;
}) {
  const ready = (ai.status === "done" || ai.status === "stopped") && ai.text.trim().length > 0;
  const title =
    review.kind === "generate"
      ? "AI draft"
      : `${TRANSFORMS.find((t) => t.mode === review.mode)?.label ?? "Edit"} — ${review.whole ? "whole script" : "selection"}`;

  return (
    <Panel className="border-ember-900">
      <div className="flex flex-wrap items-center gap-3 border-b border-ink-800 px-4 py-3">
        <PenLine className="size-4 text-ember-400" />
        <h2 className="text-[14px] font-semibold text-ink-50">{title}</h2>
        <span className="text-[12px] text-ink-400">Review before it touches your script.</span>
        <button type="button" onClick={onClose} aria-label="Discard and close" className="ml-auto rounded-md p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-100">
          <X className="size-4" />
        </button>
      </div>
      <div className="space-y-3 p-4">
        <AiRunStatus state={ai} onStop={ai.stop} onRetry={onRetry} />
        {review.kind === "transform" ? (
          <div className="grid gap-3 lg:grid-cols-2">
            <div>
              <h3 className="mb-1.5 font-mono text-[10.5px] uppercase tracking-[0.15em] text-ink-500">Original</h3>
              <div className="max-h-[40vh] overflow-y-auto whitespace-pre-wrap rounded-lg border border-ink-800 bg-ink-950/40 p-3 text-[13.5px] leading-6 text-ink-300">{review.original}</div>
            </div>
            <div>
              <h3 className="mb-1.5 font-mono text-[10.5px] uppercase tracking-[0.15em] text-ember-400">Suggestion</h3>
              <div className="max-h-[40vh] min-h-24 overflow-y-auto whitespace-pre-wrap rounded-lg border border-ink-700 bg-ink-850 p-3 text-[13.5px] leading-6 text-ink-100">{ai.text || (ai.running ? "…" : "")}</div>
            </div>
          </div>
        ) : (
          <div className="max-h-[50vh] min-h-24 overflow-y-auto whitespace-pre-wrap rounded-lg border border-ink-700 bg-ink-850 p-4 text-[14px] leading-7 text-ink-100">{ai.text || (ai.running ? "…" : "")}</div>
        )}
        {ready && (
          <div className="flex flex-wrap items-center gap-2">
            {review.kind === "generate" ? (
              editorHasText ? (
                <>
                  <Button variant="primary" size="sm" onClick={() => onApplyGenerated("replace")}>
                    Replace script
                  </Button>
                  <Button size="sm" onClick={() => onApplyGenerated("append")}>
                    Append to script
                  </Button>
                </>
              ) : (
                <Button variant="primary" size="sm" onClick={() => onApplyGenerated("replace")}>
                  Use this script
                </Button>
              )
            ) : (
              <>
                <Button variant="primary" size="sm" onClick={() => onApplyTransform("replace")}>
                  Replace {review.whole ? "script" : "selection"}
                </Button>
                <Button size="sm" onClick={() => onApplyTransform("below")}>
                  Insert below
                </Button>
              </>
            )}
            <Button size="sm" variant="ghost" onClick={onClose}>
              Discard
            </Button>
            {review.kind === "generate" && editorHasText && <span className="text-[12px] text-ink-400">Replacing saves the current script to project history first.</span>}
          </div>
        )}
      </div>
    </Panel>
  );
}

