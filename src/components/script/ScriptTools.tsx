"use client";

import { useState, type ReactNode } from "react";
import { BookOpen, Copy, Hash, Heading, Lightbulb, LogOut, Magnet, Plus, Sparkles, Text, Trash2 } from "lucide-react";
import { AiRunStatus } from "@/components/ai";
import { Badge, Button, Field, Input, Panel, Select, Textarea } from "@/components/ui";
import { parseModelJson } from "@/lib/ai/client";
import { useAiTask } from "@/lib/ai/useAiTask";
import { normalizeIdeas } from "@/lib/docs";
import { cx } from "@/lib/format";
import type { Packaging, Project, ScriptDoc } from "@/lib/types";
import { toast } from "@/stores/toasts";

type Update = (fn: (d: ScriptDoc) => ScriptDoc, opts?: { immediate?: boolean }) => void;

interface ToolProps {
  project: Project;
  doc: ScriptDoc;
  update: Update;
  available: boolean;
}

const TABS = [
  { id: "ideas", label: "Ideas", icon: Lightbulb },
  { id: "research", label: "Research", icon: BookOpen },
  { id: "hooks", label: "Hooks", icon: Magnet },
  { id: "outros", label: "Outros", icon: LogOut },
  { id: "titles", label: "Titles", icon: Heading },
  { id: "description", label: "Description", icon: Text },
  { id: "tags", label: "Tags", icon: Hash },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function ScriptTools(props: ToolProps) {
  const [tab, setTab] = useState<TabId>("ideas");
  return (
    <Panel className="2xl:sticky 2xl:top-4">
      <div role="tablist" aria-label="Script tools" className="flex flex-wrap gap-1 border-b border-ink-800 p-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            id={`tool-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`tool-panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={cx(
              "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] transition-colors",
              tab === t.id ? "bg-ink-800 text-ink-50" : "text-ink-400 hover:bg-ink-850 hover:text-ink-100",
            )}
          >
            <t.icon className="size-3.5" />
            {t.label}
          </button>
        ))}
      </div>
      {/* Panels stay mounted so a running generation survives switching tabs. */}
      {TABS.map((t) => (
        <div key={t.id} role="tabpanel" id={`tool-panel-${t.id}`} aria-labelledby={`tool-tab-${t.id}`} hidden={tab !== t.id} className="max-h-none p-4 2xl:max-h-[calc(100dvh-8rem)] 2xl:overflow-y-auto">
          {t.id === "ideas" && <IdeasTool {...props} />}
          {t.id === "research" && <ResearchTool {...props} />}
          {t.id === "hooks" && <OptionsTool {...props} kind="hooks" />}
          {t.id === "outros" && <OptionsTool {...props} kind="outros" />}
          {t.id === "titles" && <OptionsTool {...props} kind="titles" />}
          {t.id === "description" && <DescriptionTool {...props} />}
          {t.id === "tags" && <TagsTool {...props} />}
        </div>
      ))}
    </Panel>
  );
}

function Intro({ children }: { children: ReactNode }) {
  return <p className="mb-3 text-[12.5px] leading-relaxed text-ink-400">{children}</p>;
}

function briefOf(project: Project) {
  return { name: project.name, niche: project.niche, description: project.description };
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied.", "success");
  } catch {
    toast("Clipboard access was blocked by the browser.", "error");
  }
}

/* ----------------------------------- Ideas ----------------------------------- */

function IdeasTool({ project, doc, update, available }: ToolProps) {
  const ai = useAiTask();
  const [direction, setDirection] = useState("");
  const [count, setCount] = useState(8);

  const run = async () => {
    const result = await ai.run("script.ideas", { brief: briefOf(project), settings: doc.settings, count, avoid: doc.ideas.map((i) => i.title), direction });
    if (!result) return;
    try {
      const ideas = normalizeIdeas((parseModelJson(result.text) as { ideas?: unknown }).ideas);
      if (!ideas.length) throw new Error();
      update((d) => {
        const seen = new Set(d.ideas.map((i) => i.title.toLowerCase()));
        return { ...d, ideas: [...ideas.filter((i) => !seen.has(i.title.toLowerCase())), ...d.ideas].slice(0, 40) };
      }, { immediate: true });
    } catch (e) {
      ai.fail(e instanceof Error && e.message ? e.message : "The model returned no usable ideas. Try again.");
    }
  };

  return (
    <div>
      <Intro>Angles for this video, based on the project niche and brief. Pick one to set the topic.</Intro>
      <div className="space-y-2">
        <Input value={direction} onChange={(e) => setDirection(e.target.value)} placeholder="Optional direction, e.g. “lesser-known stories”" aria-label="Direction for ideas" />
        <div className="flex items-center gap-2">
          <Select value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="Number of ideas" className="w-28">
            {[5, 8, 12].map((n) => (
              <option key={n} value={n}>
                {n} ideas
              </option>
            ))}
          </Select>
          <Button variant="primary" size="md" icon={<Sparkles className="size-4" />} disabled={!available || ai.running} onClick={() => void run()} className="flex-1">
            Generate ideas
          </Button>
        </div>
        {!project.niche && !direction && <p className="text-[12px] text-ink-500">Tip: set a niche on the project or add a direction for sharper ideas.</p>}
      </div>
      <div className="mt-3">
        <AiRunStatus state={ai} onStop={ai.stop} onRetry={() => void run()} label="Thinking of ideas" />
      </div>
      <ul className="mt-3 space-y-2">
        {doc.ideas.map((idea) => {
          const current = doc.topic.trim() === idea.title.trim();
          return (
            <li key={idea.title} className={cx("rounded-xl border p-3", current ? "border-ember-900 bg-ember-900/30" : "border-ink-800 bg-ink-850")}>
              <p className="text-[13.5px] font-medium text-ink-50">{idea.title}</p>
              {idea.angle && <p className="mt-1 text-[12.5px] text-ink-300">{idea.angle}</p>}
              {idea.hook && <p className="mt-1.5 border-l-2 border-ink-700 pl-2 text-[12.5px] italic text-ink-300">“{idea.hook}”</p>}
              {idea.whyItWorks && <p className="mt-1.5 text-[12px] text-ink-500">{idea.whyItWorks}</p>}
              <div className="mt-2 flex items-center gap-1">
                {current ? (
                  <Badge tone="ember">Current topic</Badge>
                ) : (
                  <Button size="sm" onClick={() => update((d) => ({ ...d, topic: idea.title }), { immediate: true })}>
                    Use as topic
                  </Button>
                )}
                <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} aria-label={`Remove idea ${idea.title}`} onClick={() => update((d) => ({ ...d, ideas: d.ideas.filter((i) => i.title !== idea.title) }), { immediate: true })}>
                  Remove
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ---------------------------------- Research --------------------------------- */

function ResearchTool({ project, doc, update, available }: ToolProps) {
  const ai = useAiTask();
  const topic = doc.topic.trim() || project.name;
  const run = () => void ai.run("script.research", { brief: briefOf(project), settings: doc.settings, topic });
  const ready = (ai.status === "done" || ai.status === "stopped") && ai.text.trim();

  return (
    <div>
      <Intro>
        A research brief for <span className="text-ink-200">{topic || "your topic"}</span>: key facts, misconceptions, story beats and what to verify. It comes from the model’s own knowledge, not a live web search — check anything marked [VERIFY] before publishing.
      </Intro>
      <Button variant="primary" icon={<Sparkles className="size-4" />} disabled={!available || ai.running || !topic} onClick={run} className="w-full">
        {doc.research.trim() ? "Generate a new brief" : "Generate research brief"}
      </Button>
      <div className="mt-3 space-y-3">
        <AiRunStatus state={ai} onStop={ai.stop} onRetry={run} label="Researching" />
        {ai.status !== "idle" && ai.text && <div className="max-h-[45vh] overflow-y-auto whitespace-pre-wrap rounded-lg border border-ink-700 bg-ink-850 p-3 text-[13px] leading-6 text-ink-100">{ai.text}</div>}
        {ready && (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                update((d) => ({ ...d, research: ai.text.trim(), useResearch: true }), { immediate: true });
                ai.reset();
                toast("Research brief saved.", "success");
              }}
            >
              {doc.research.trim() ? "Replace saved brief" : "Save brief"}
            </Button>
            <Button size="sm" variant="ghost" onClick={ai.reset}>
              Discard
            </Button>
          </div>
        )}
      </div>
      <Field label="Saved research brief" htmlFor="research-brief" hint="Editable. Sent with Generate script when “Include the research brief” is on.">
        <Textarea id="research-brief" rows={10} value={doc.research} onChange={(e) => update((d) => ({ ...d, research: e.target.value }))} placeholder="Nothing saved yet. Paste your own notes here too." />
      </Field>
    </div>
  );
}

/* ------------------------------ Hooks / outros / titles ----------------------- */

const OPTION_COPY = {
  hooks: { title: "Opening hooks", intro: "Alternative first 5–15 seconds. Insert one at the top of the script or save it for later.", button: "Generate hooks", count: 5, saved: "Saved hooks" },
  outros: { title: "Outros & calls to action", intro: "Alternative endings with a natural call to action.", button: "Generate outros", count: 5, saved: "Saved outros" },
  titles: { title: "Titles", intro: "Accurate, clickable title options. Choose one as the video title (used later for SEO and upload).", button: "Generate titles", count: 10, saved: "Saved title options" },
} as const;

type OptionKind = keyof typeof OPTION_COPY;
const SAVED_KEY: Record<OptionKind, keyof Pick<Packaging, "hooks" | "outros" | "titleOptions">> = { hooks: "hooks", outros: "outros", titles: "titleOptions" };

function parseItems(text: string): { text: string; technique: string }[] {
  const raw = (parseModelJson(text) as { items?: unknown }).items;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}))
    .filter((x) => typeof x.text === "string" && x.text.trim())
    .map((x) => ({ text: String(x.text).trim(), technique: typeof x.technique === "string" ? x.technique : "" }));
}

function OptionsTool({ project, doc, update, available, kind }: ToolProps & { kind: OptionKind }) {
  const ai = useAiTask();
  const [fresh, setFresh] = useState<{ text: string; technique: string }[]>([]);
  const copy = OPTION_COPY[kind];
  const key = SAVED_KEY[kind];
  const saved = doc.packaging[key];
  const hasSource = !!(doc.topic.trim() || doc.text.trim());

  const run = async () => {
    setFresh([]);
    const input = { brief: briefOf(project), settings: doc.settings, topic: doc.topic, script: doc.text.slice(0, 20000), count: copy.count };
    const task = kind === "hooks" ? "script.hooks" : kind === "outros" ? "script.outros" : "script.titles";
    const result = await ai.run(task, input);
    if (!result) return;
    try {
      const items = parseItems(result.text);
      if (!items.length) throw new Error("The model returned no usable options. Try again.");
      setFresh(items);
    } catch (e) {
      ai.fail(e instanceof Error ? e.message : "Could not read the model's response.");
    }
  };

  const save = (text: string) => update((d) => ({ ...d, packaging: { ...d.packaging, [key]: d.packaging[key].includes(text) ? d.packaging[key] : [...d.packaging[key], text] } }), { immediate: true });
  const unsave = (text: string) => update((d) => ({ ...d, packaging: { ...d.packaging, [key]: d.packaging[key].filter((t) => t !== text) } }), { immediate: true });
  const insert = (text: string) => {
    update((d) => ({ ...d, text: kind === "hooks" ? `${text}\n\n${d.text.replace(/^\s+/, "")}` : `${d.text.replace(/\s+$/, "")}\n\n${text}\n` }), { immediate: true });
    toast(kind === "hooks" ? "Hook inserted at the start of the script." : "Outro appended to the script.", "success");
  };
  const chooseTitle = (text: string) => update((d) => ({ ...d, packaging: { ...d.packaging, title: text } }), { immediate: true });

  const actions = (text: string) => (
    <div className="mt-2 flex flex-wrap items-center gap-1">
      {kind === "titles" ? (
        doc.packaging.title === text ? (
          <Badge tone="ember">Chosen title</Badge>
        ) : (
          <Button size="sm" onClick={() => chooseTitle(text)}>
            Use as title
          </Button>
        )
      ) : (
        <Button size="sm" onClick={() => insert(text)}>
          {kind === "hooks" ? "Insert at start" : "Append to script"}
        </Button>
      )}
      <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => void copyText(text)} aria-label="Copy">
        Copy
      </Button>
    </div>
  );

  return (
    <div>
      <Intro>{copy.intro}</Intro>
      {kind === "titles" && (
        <Field label="Video title" htmlFor="video-title" hint={<CharCount n={doc.packaging.title.length} soft={70} hard={100} />}>
          <Input id="video-title" value={doc.packaging.title} maxLength={100} onChange={(e) => update((d) => ({ ...d, packaging: { ...d.packaging, title: e.target.value } }))} placeholder="Choose one below or type your own" />
        </Field>
      )}
      <Button variant="primary" icon={<Sparkles className="size-4" />} disabled={!available || ai.running || !hasSource} onClick={() => void run()} className={cx("w-full", kind === "titles" && "mt-3")}>
        {copy.button}
      </Button>
      {!hasSource && <p className="mt-2 text-[12px] text-ink-500">Add a topic or write some script first.</p>}
      <div className="mt-3">
        <AiRunStatus state={ai} onStop={ai.stop} onRetry={() => void run()} />
      </div>
      {fresh.length > 0 && (
        <ul className="mt-3 space-y-2">
          {fresh.map((item) => (
            <li key={item.text} className="rounded-xl border border-ink-800 bg-ink-850 p-3">
              <p className="whitespace-pre-wrap text-[13.5px] text-ink-50">{item.text}</p>
              {item.technique && <p className="mt-1 text-[11.5px] text-ink-500">{item.technique}</p>}
              <div className="flex items-center justify-between">
                {actions(item.text)}
                {saved.includes(item.text) ? (
                  <span className="mt-2 text-[11.5px] text-sage-400">Saved</span>
                ) : (
                  <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => save(item.text)} className="mt-2">
                    Save
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {saved.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 font-mono text-[10.5px] uppercase tracking-[0.15em] text-ink-500">{copy.saved}</h3>
          <ul className="space-y-2">
            {saved.map((text) => (
              <li key={text} className="rounded-xl border border-ink-800 p-3">
                <p className="whitespace-pre-wrap text-[13px] text-ink-200">{text}</p>
                <div className="flex items-center justify-between">
                  {actions(text)}
                  <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => unsave(text)} className="mt-2" aria-label="Remove saved option">
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function CharCount({ n, soft, hard }: { n: number; soft: number; hard: number }) {
  return (
    <span className={cx("font-mono", n > hard ? "text-rose-400" : n > soft ? "text-amber-400" : "text-ink-500")}>
      {n}/{hard}
      {n > soft && n <= hard ? ` · may be cut off after ${soft}` : ""}
    </span>
  );
}

/* -------------------------------- Description -------------------------------- */

function DescriptionTool({ project, doc, update, available }: ToolProps) {
  const ai = useAiTask();
  const hasSource = !!(doc.topic.trim() || doc.text.trim());
  const run = () => void ai.run("script.description", { brief: briefOf(project), settings: doc.settings, topic: doc.topic, script: doc.text.slice(0, 30000) });
  const ready = (ai.status === "done" || ai.status === "stopped") && ai.text.trim();

  return (
    <div>
      <Intro>A YouTube description drafted from the script, with chapter placeholders to adjust after editing.</Intro>
      <Button variant="primary" icon={<Sparkles className="size-4" />} disabled={!available || ai.running || !hasSource} onClick={run} className="w-full">
        Generate description
      </Button>
      <div className="mt-3 space-y-3">
        <AiRunStatus state={ai} onStop={ai.stop} onRetry={run} />
        {ai.status !== "idle" && ai.text && <div className="max-h-[40vh] overflow-y-auto whitespace-pre-wrap rounded-lg border border-ink-700 bg-ink-850 p-3 text-[13px] leading-6 text-ink-100">{ai.text}</div>}
        {ready && (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                update((d) => ({ ...d, packaging: { ...d.packaging, description: ai.text.trim() } }), { immediate: true });
                ai.reset();
              }}
            >
              {doc.packaging.description.trim() ? "Replace description" : "Use description"}
            </Button>
            <Button size="sm" variant="ghost" onClick={ai.reset}>
              Discard
            </Button>
          </div>
        )}
      </div>
      <div className="mt-4">
        <Field label="Description" htmlFor="video-description" hint={<CharCount n={doc.packaging.description.length} soft={4500} hard={5000} />}>
          <Textarea id="video-description" rows={12} value={doc.packaging.description} onChange={(e) => update((d) => ({ ...d, packaging: { ...d.packaging, description: e.target.value } }))} />
        </Field>
        {doc.packaging.description.trim() && (
          <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => void copyText(doc.packaging.description)} className="mt-2">
            Copy description
          </Button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------ Tags ----------------------------------- */

const splitList = (v: string) =>
  v
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

function TagsTool({ project, doc, update, available }: ToolProps) {
  const ai = useAiTask();
  const [fresh, setFresh] = useState<{ hashtags: string[]; keywords: string[] } | null>(null);
  const hasSource = !!(doc.topic.trim() || doc.text.trim());
  const keywordChars = doc.packaging.keywords.join(",").length;

  const run = async () => {
    setFresh(null);
    const result = await ai.run("script.tags", { brief: briefOf(project), settings: doc.settings, topic: doc.topic, script: doc.text.slice(0, 20000) });
    if (!result) return;
    try {
      const j = parseModelJson(result.text) as { hashtags?: unknown; keywords?: unknown };
      const clean = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()) : []);
      const hashtags = clean(j.hashtags).map((h) => (h.startsWith("#") ? h : `#${h}`).replace(/\s+/g, ""));
      const keywords = clean(j.keywords);
      if (!hashtags.length && !keywords.length) throw new Error("The model returned no tags. Try again.");
      setFresh({ hashtags, keywords });
    } catch (e) {
      ai.fail(e instanceof Error ? e.message : "Could not read the model's response.");
    }
  };

  return (
    <div>
      <Intro>Hashtags for the description and keywords for the video’s tags field. Suggestions only — no search-volume figures are claimed.</Intro>
      <Button variant="primary" icon={<Sparkles className="size-4" />} disabled={!available || ai.running || !hasSource} onClick={() => void run()} className="w-full">
        Suggest hashtags & keywords
      </Button>
      <div className="mt-3">
        <AiRunStatus state={ai} onStop={ai.stop} onRetry={() => void run()} />
      </div>
      {fresh && (
        <div className="mt-3 rounded-xl border border-ink-800 bg-ink-850 p-3">
          <div className="flex flex-wrap gap-1.5">
            {fresh.hashtags.map((h) => (
              <Badge key={h} tone="azure">
                {h}
              </Badge>
            ))}
          </div>
          <p className="mt-2 text-[12.5px] leading-relaxed text-ink-300">{fresh.keywords.join(", ")}</p>
          <div className="mt-3 flex gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                update((d) => ({ ...d, packaging: { ...d.packaging, hashtags: fresh.hashtags, keywords: fresh.keywords } }), { immediate: true });
                setFresh(null);
                ai.reset();
              }}
            >
              Use these
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setFresh(null); ai.reset(); }}>
              Discard
            </Button>
          </div>
        </div>
      )}
      <div className="mt-4 space-y-3">
        <Field label="Hashtags" htmlFor="hashtags" hint="Comma-separated. YouTube shows the first three above the title.">
          <ListInput id="hashtags" value={doc.packaging.hashtags} onCommit={(v) => update((d) => ({ ...d, packaging: { ...d.packaging, hashtags: v.map((h) => (h.startsWith("#") ? h : `#${h}`).replace(/\s+/g, "")) } }))} />
        </Field>
        <Field label="Keywords / tags" htmlFor="keywords" hint={<CharCount n={keywordChars} soft={450} hard={500} />}>
          <ListInput id="keywords" value={doc.packaging.keywords} rows={4} onCommit={(v) => update((d) => ({ ...d, packaging: { ...d.packaging, keywords: v } }))} />
        </Field>
      </div>
    </div>
  );
}

/** Comma-separated list editor that keeps the raw text while typing. */
function ListInput({ id, value, onCommit, rows = 2 }: { id: string; value: string[]; onCommit: (v: string[]) => void; rows?: number }) {
  const joined = value.join(", ");
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Textarea
      id={id}
      rows={rows}
      className="min-h-0"
      value={draft ?? joined}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null) onCommit(splitList(draft));
        setDraft(null);
      }}
    />
  );
}
