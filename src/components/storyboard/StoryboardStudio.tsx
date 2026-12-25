"use client";

import Link from "next/link";
import { use, useCallback, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Copy, Download, LayoutPanelTop, Mic, PenLine, Plus, Sparkles, Trash2, Users } from "lucide-react";
import { AiRunStatus, AiSetupNotice, ProviderPicker, useAiAvailable } from "@/components/ai";
import { BackToProject, ProjectScoped } from "@/components/projects/ProjectScoped";
import { StatusBadge } from "@/components/projects/shared";
import { SaveIndicator } from "@/components/script/ScriptStudio";
import { Button, ButtonLink, EmptyState, Field, Input, Page, Panel, PanelHeader, Textarea } from "@/components/ui";
import { parseModelJson } from "@/lib/ai/client";
import { useAiTask } from "@/lib/ai/useAiTask";
import { blankScene, composeImagePrompt, normalizeCharacter, normalizeScene, normalizeScript, normalizeStoryboard, spokenWordCount, wordCount } from "@/lib/docs";
import { downloadBlob, safeFilename } from "@/lib/download";
import { formatDuration, newId } from "@/lib/format";
import { storyboardToCsv, storyboardToJson, storyboardToMarkdown } from "@/lib/storyboardExport";
import type { Character, Project, Scene, StoryboardDoc } from "@/lib/types";
import { useDocDraft } from "@/lib/useDocDraft";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";
import { SceneCard } from "./SceneCard";

export function StoryboardStudio({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectScoped id={id} backHref="/storyboard" backLabel="Choose another project">
      {(project) => <StoryboardInner key={project.id} project={project} />}
    </ProjectScoped>
  );
}

interface Proposal {
  scenes: Scene[];
  characters: Character[];
}

function StoryboardInner({ project }: { project: Project }) {
  const updateProject = useProjects((s) => s.update);
  const snapshot = useProjects((s) => s.snapshot);
  const external = useMemo(() => normalizeStoryboard(project.storyboard), [project.storyboard]);
  const persist = useCallback((doc: StoryboardDoc) => updateProject(project.id, { storyboard: doc }), [project.id, updateProject]);
  const { doc: board, update, flush, saveState } = useDocDraft(external, persist);
  const script = useMemo(() => normalizeScript(project.script, project), [project]);
  const { available } = useAiAvailable();
  const ai = useAiTask();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [targetScenes, setTargetScenes] = useState(() => {
    // About one scene per 8 seconds of narration; the target length is used until a script exists.
    const words = spokenWordCount(script.text);
    const seconds = words ? (words / script.settings.wordsPerMinute) * 60 : script.settings.durationMin * 60;
    return Math.max(3, Math.min(40, Math.round(seconds / 8)));
  });

  const hasScript = !!script.text.trim();
  const totalSec = board.scenes.reduce((a, s) => a + s.durationSec, 0);
  const scriptSec = Math.round((spokenWordCount(script.text) / script.settings.wordsPerMinute) * 60);
  const stale = board.scenes.length > 0 && board.scriptUpdatedAt !== null && script.updatedAt > board.scriptUpdatedAt;
  const coverage = hasScript && board.scenes.length ? Math.round((board.scenes.reduce((a, s) => a + wordCount(s.narration), 0) / Math.max(1, spokenWordCount(script.text))) * 100) : null;

  const starts = useMemo(() => {
    const out: number[] = [];
    for (let i = 0, t = 0; i < board.scenes.length; t += board.scenes[i].durationSec, i++) out.push(t);
    return out;
  }, [board.scenes]);

  const setScenes = (fn: (scenes: Scene[]) => Scene[], immediate = false) => update((d) => ({ ...d, scenes: fn(d.scenes) }), { immediate });

  const generate = async () => {
    setProposal(null);
    const result = await ai.run("storyboard.generate", {
      brief: { name: project.name, niche: project.niche, description: project.description },
      settings: script.settings,
      script: script.text,
      visualStyle: board.visualStyle,
      aspect: project.exportSettings.aspect,
      characters: board.characters,
      targetScenes,
    });
    if (!result) return;
    try {
      const raw = parseModelJson(result.text) as { scenes?: unknown; characters?: unknown };
      if (!Array.isArray(raw.scenes) || raw.scenes.length === 0) throw new Error("The model returned no scenes. Try again.");
      // Keep existing characters; add new ones the model introduced.
      const characters = [...board.characters];
      for (const c of Array.isArray(raw.characters) ? raw.characters : []) {
        const n = normalizeCharacter(c);
        if (n && !characters.some((x) => x.name.toLowerCase() === n.name.toLowerCase())) characters.push({ ...n, id: newId("chr") });
      }
      const byName = new Map(characters.map((c) => [c.name.toLowerCase(), c.id]));
      const scenes = raw.scenes.map((s) => {
        const names = Array.isArray((s as { characterNames?: unknown }).characterNames) ? ((s as { characterNames: unknown[] }).characterNames as unknown[]) : [];
        const ids = names.map((n) => (typeof n === "string" ? byName.get(n.toLowerCase()) : undefined)).filter((x): x is string => !!x);
        return { ...normalizeScene(s), id: newId("scn"), characterIds: [...new Set(ids)] };
      });
      if (board.scenes.length === 0) applyProposal({ scenes, characters }, false);
      else setProposal({ scenes, characters });
    } catch (e) {
      ai.fail(e instanceof Error ? e.message : "Could not read the storyboard.");
    }
  };

  const applyProposal = async (p: Proposal, withSnapshot: boolean) => {
    if (withSnapshot) {
      await flush();
      await snapshot(project.id, "Before storyboard regeneration");
    }
    update((d) => ({ ...d, scenes: p.scenes, characters: p.characters, scriptUpdatedAt: script.updatedAt || Date.now() }), { immediate: true });
    setProposal(null);
    ai.reset();
    setExpanded(null);
    toast(`${p.scenes.length} scenes ready.${withSnapshot ? " The previous storyboard is in project history." : ""}`, "success");
  };

  const exportAs = (kind: "csv" | "md" | "json") => {
    const name = safeFilename(project.name);
    if (kind === "csv") downloadBlob(new Blob([storyboardToCsv(board, project)], { type: "text/csv;charset=utf-8" }), `${name}-storyboard.csv`);
    if (kind === "md") downloadBlob(new Blob([storyboardToMarkdown(board, project)], { type: "text/markdown;charset=utf-8" }), `${name}-storyboard.md`);
    if (kind === "json") downloadBlob(new Blob([storyboardToJson(board, project)], { type: "application/json" }), `${name}-storyboard.json`);
  };

  const copyAllPrompts = async () => {
    const text = board.scenes.map((s, i) => `Scene ${i + 1}${s.title ? ` — ${s.title}` : ""}\n${composeImagePrompt(s, board, project.exportSettings.aspect)}`).join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      toast(`${board.scenes.length} image prompts copied.`, "success");
    } catch {
      toast("Clipboard access was blocked by the browser.", "error");
    }
  };

  return (
    <Page className="max-w-[1500px]">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-5">
        <div className="min-w-0">
          <BackToProject project={project} />
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] font-semibold tracking-tight text-ink-50">Storyboard</h1>
            <StatusBadge status={project.status} />
            <SaveIndicator state={saveState} />
          </div>
          {board.scenes.length > 0 && (
            <p className="mt-1 text-[12.5px] text-ink-400">
              {board.scenes.length} scenes · {formatDuration(totalSec)}
              {hasScript && <> · script reads in about {formatDuration(scriptSec)}</>}
              {coverage !== null && <> · narration covers {coverage}% of the script’s words</>}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/script/${project.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] text-ink-200 hover:bg-ink-800">
            <PenLine className="size-3.5" /> Script
          </Link>
          <Link href={`/voice/${project.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] text-ink-200 hover:bg-ink-800">
            <Mic className="size-3.5" /> Narrate
          </Link>
          <ProviderPicker />
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {!available && <AiSetupNotice compact />}

          {stale && (
            <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-[#4a3a17] bg-amber-900/60 px-4 py-3 text-[13px] text-amber-400">
              <AlertTriangle className="size-4 shrink-0" />
              <span className="min-w-0 flex-1">The script was edited after these scenes were generated. Narration here may not match.</span>
            </div>
          )}

          <Panel>
            <div className="flex flex-wrap items-end gap-3 p-4">
              <div className="min-w-0 flex-1">
                <h2 className="text-[14px] font-semibold text-ink-50">{board.scenes.length ? "Regenerate from script" : "Break the script into scenes"}</h2>
                <p className="mt-0.5 text-[12.5px] text-ink-400">
                  {hasScript ? `Uses the current script (${spokenWordCount(script.text).toLocaleString()} words), visual style and character sheet.` : "Write or generate a script first."}
                </p>
              </div>
              <label className="flex items-center gap-2 text-[12.5px] text-ink-300">
                About
                <Input type="number" min={3} max={60} value={targetScenes} onChange={(e) => setTargetScenes(Math.max(3, Math.min(60, Math.round(Number(e.target.value)) || 3)))} className="h-9 w-16" aria-label="Target number of scenes" />
                scenes
              </label>
              <Button variant="primary" icon={<Sparkles className="size-4" />} disabled={!available || !hasScript || ai.running} onClick={() => void generate()}>
                {board.scenes.length ? "Regenerate scenes" : "Generate storyboard"}
              </Button>
            </div>
            {ai.status !== "idle" && (
              <div className="space-y-2 border-t border-ink-800 px-4 py-3">
                <AiRunStatus state={ai} onStop={ai.stop} onRetry={() => void generate()} label="Storyboarding" />
                {ai.running && <p className="font-mono text-[11px] text-ink-500">Received {ai.text.length.toLocaleString()} characters…</p>}
              </div>
            )}
            {proposal && (
              <div className="flex flex-wrap items-center gap-3 border-t border-ink-800 bg-ink-850 px-4 py-3 text-[13px]">
                <span className="min-w-0 flex-1 text-ink-200">
                  New storyboard ready: {proposal.scenes.length} scenes, {formatDuration(proposal.scenes.reduce((a, s) => a + s.durationSec, 0))}. Replace the current {board.scenes.length} scenes?
                </span>
                <Button size="sm" variant="primary" onClick={() => void applyProposal(proposal, true)}>
                  Replace scenes
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setProposal(null); ai.reset(); }}>
                  Keep current
                </Button>
              </div>
            )}
          </Panel>

          {board.scenes.length === 0 ? (
            hasScript ? (
              <EmptyState icon={<LayoutPanelTop className="size-5" />} title="No scenes yet" description="Generate a storyboard from the script, or add scenes by hand." action={<Button icon={<Plus className="size-4" />} onClick={() => { const s = blankScene(); setScenes((x) => [...x, s], true); setExpanded(s.id); }}>Add a scene</Button>} />
            ) : (
              <EmptyState
                icon={<PenLine className="size-5" />}
                title="Start with a script"
                description="Scenes are built from narration. Write or generate the script, then come back."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <ButtonLink href={`/script/${project.id}`} variant="primary" icon={<ArrowRight className="size-4" />}>
                      Open Script Studio
                    </ButtonLink>
                    <Button icon={<Plus className="size-4" />} onClick={() => { const s = blankScene(); setScenes((x) => [...x, s], true); setExpanded(s.id); }}>
                      Add scene manually
                    </Button>
                  </div>
                }
              />
            )
          ) : (
            <>
              <ol className="space-y-2.5" aria-label="Scenes">
                {board.scenes.map((scene, i) => (
                  <SceneCard
                    key={scene.id}
                    project={project}
                    board={board}
                    scene={scene}
                    index={i}
                    start={starts[i]}
                    expanded={expanded === scene.id}
                    available={available}
                    onToggle={() => setExpanded((x) => (x === scene.id ? null : scene.id))}
                    onChange={(patch, immediate) => setScenes((all) => all.map((s) => (s.id === scene.id ? { ...s, ...patch } : s)), immediate)}
                    onMove={(dir) =>
                      setScenes((all) => {
                        const next = [...all];
                        const j = i + dir;
                        if (j < 0 || j >= next.length) return all;
                        [next[i], next[j]] = [next[j], next[i]];
                        return next;
                      }, true)
                    }
                    onDuplicate={() => {
                      const copy = { ...structuredClone(scene), id: newId("scn"), title: scene.title ? `${scene.title} (copy)` : "" };
                      setScenes((all) => [...all.slice(0, i + 1), copy, ...all.slice(i + 1)], true);
                      setExpanded(copy.id);
                    }}
                    onDelete={() => {
                      const removed = scene;
                      setScenes((all) => all.filter((s) => s.id !== scene.id), true);
                      toast({
                        title: `Scene ${i + 1} deleted.`,
                        tone: "neutral",
                        action: { label: "Undo", run: () => setScenes((all) => [...all.slice(0, i), removed, ...all.slice(i)], true) },
                      });
                    }}
                  />
                ))}
              </ol>
              <Button
                variant="secondary"
                icon={<Plus className="size-4" />}
                onClick={() => {
                  const s = blankScene();
                  setScenes((x) => [...x, s], true);
                  setExpanded(s.id);
                }}
              >
                Add scene
              </Button>
            </>
          )}
        </div>

        <aside className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:self-start">
          <Panel>
            <PanelHeader title="Visual style" description="Applied to every image prompt." />
            <div className="p-4">
              <Textarea
                aria-label="Visual style"
                rows={3}
                className="min-h-0"
                value={board.visualStyle}
                onChange={(e) => update((d) => ({ ...d, visualStyle: e.target.value }))}
                placeholder="e.g. cinematic documentary, golden-hour light, 35mm film grain, muted earth tones"
              />
            </div>
          </Panel>
          <CharacterSheet board={board} onChange={(characters, immediate) => update((d) => ({ ...d, characters, scenes: d.scenes.map((s) => ({ ...s, characterIds: s.characterIds.filter((id) => characters.some((c) => c.id === id)) })) }), { immediate })} />
          {board.scenes.length > 0 && (
            <Panel>
              <PanelHeader title="Export" description="Shot lists for production or other tools." />
              <div className="grid gap-2 p-4">
                <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} onClick={() => exportAs("csv")}>
                  Shot list (.csv)
                </Button>
                <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} onClick={() => exportAs("md")}>
                  Storyboard document (.md)
                </Button>
                <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} onClick={() => exportAs("json")}>
                  Storyboard data (.json)
                </Button>
                <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => void copyAllPrompts()}>
                  Copy all image prompts
                </Button>
              </div>
            </Panel>
          )}
        </aside>
      </div>
    </Page>
  );
}

function CharacterSheet({ board, onChange }: { board: StoryboardDoc; onChange: (c: Character[], immediate?: boolean) => void }) {
  const set = (id: string, patch: Partial<Character>) => onChange(board.characters.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  return (
    <Panel>
      <PanelHeader
        title={
          <span className="inline-flex items-center gap-2">
            <Users className="size-4 text-ink-400" /> Character sheet
          </span>
        }
        description="Recurring people or creatures. Their description is repeated in each prompt that shows them, to keep them consistent."
      />
      <div className="space-y-3 p-4">
        {board.characters.length === 0 && <p className="text-[12.5px] text-ink-500">No characters yet. Generation adds any it finds in the script.</p>}
        {board.characters.map((c) => (
          <div key={c.id} className="space-y-2 rounded-xl border border-ink-800 p-3">
            <div className="flex items-center gap-2">
              <Input aria-label="Character name" value={c.name} onChange={(e) => set(c.id, { name: e.target.value })} className="h-8 text-[13px] font-medium" placeholder="Name" />
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove ${c.name || "character"}`}
                onClick={() => onChange(board.characters.filter((x) => x.id !== c.id), true)}
                className="hover:text-rose-400"
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
            <Field label="Appearance" htmlFor={`chr-${c.id}`}>
              <Textarea id={`chr-${c.id}`} rows={3} className="min-h-0 text-[13px]" value={c.appearance} onChange={(e) => set(c.id, { appearance: e.target.value })} placeholder="Age, build, face, hair, clothing, distinguishing features" />
            </Field>
            <p className="font-mono text-[11px] text-ink-500">In {board.scenes.filter((s) => s.characterIds.includes(c.id)).length} scenes</p>
          </div>
        ))}
        <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={() => onChange([...board.characters, { id: newId("chr"), name: "", appearance: "", referenceAssetId: null }], true)}>
          Add character
        </Button>
      </div>
    </Panel>
  );
}
