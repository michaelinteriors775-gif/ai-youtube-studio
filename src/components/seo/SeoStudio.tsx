"use client";

import { AlertCircle, AlertTriangle, Check as CheckIcon, Copy, Info, Plus, Sparkles, Star, Trash2, X } from "lucide-react";
import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AiRunStatus, AiSetupNotice, useAiAvailable } from "@/components/ai";
import { BackToProject, ProjectScoped } from "@/components/projects/ProjectScoped";
import { Badge, Button, Field, IconButton, Input, Page, Panel, PanelHeader, Textarea } from "@/components/ui";
import { parseModelJson } from "@/lib/ai/client";
import type { TaskInputs } from "@/lib/ai/protocol";
import { useAiTask } from "@/lib/ai/useAiTask";
import { normalizeScript } from "@/lib/docs";
import { normalizeTimeline } from "@/lib/editor/model";
import { cx } from "@/lib/format";
import {
  buildDescription,
  creditLine,
  DESCRIPTION_MAX,
  descriptionChecks,
  hashtagChecks,
  licenseInfo,
  normalizeHashtag,
  normalizeSeo,
  planChapters,
  seedSeo,
  stripChapters,
  tagChecks,
  tagsLength,
  TAGS_MAX,
  timestamp,
  TITLE_MAX,
  titleChecks,
  usedAssets,
  type Check,
} from "@/lib/seo/model";
import type { Project, SeoDoc } from "@/lib/types";
import { useDocDraft, type SaveState } from "@/lib/useDocDraft";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";

export function SeoEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProjectScoped id={id} backHref="/seo" backLabel="Choose another project">
      {(project) => <SeoShell key={project.id} project={project} />}
    </ProjectScoped>
  );
}

const SAVE_LABEL: Record<SaveState, string> = { saved: "Saved", dirty: "Unsaved changes", saving: "Saving…", error: "Couldn't save — check browser storage" };

async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied.`, "success");
  } catch {
    toast("Clipboard access was blocked by the browser.", "error");
  }
}

function Checks({ items }: { items: Check[] }) {
  return (
    <ul className="mt-2 space-y-1">
      {items.map((c, i) => {
        const Icon = c.level === "error" ? AlertCircle : c.level === "warn" ? AlertTriangle : c.level === "ok" ? CheckIcon : Info;
        return (
          <li key={i} className={cx("flex gap-2 text-[12px] leading-snug", c.level === "error" ? "text-rose-400" : c.level === "warn" ? "text-amber-400" : c.level === "ok" ? "text-sage-400" : "text-ink-400")}>
            <Icon className="mt-0.5 size-3.5 shrink-0" />
            <span>{c.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Section({ title, description, actions, children }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <Panel>
      <PanelHeader title={title} description={description} actions={actions} />
      <div className="space-y-3 p-5">{children}</div>
    </Panel>
  );
}

const briefOf = (p: Project) => ({ name: p.name, niche: p.niche, description: p.description });

function SeoShell({ project }: { project: Project }) {
  const assets = useAssets((s) => s.assets);
  const updateProject = useProjects((s) => s.update);
  const external = useMemo(() => normalizeSeo(project.seo) ?? seedSeo(project), [project.seo]); // eslint-disable-line react-hooks/exhaustive-deps
  const persist = useCallback((doc: SeoDoc) => updateProject(project.id, { seo: doc }), [project.id, updateProject]);
  const { doc, update, flush, saveState } = useDocDraft(external, persist);
  const { available } = useAiAvailable();
  const script = useMemo(() => normalizeScript(project.script, project), [project]);
  const timeline = useMemo(() => normalizeTimeline(project.timeline), [project.timeline]);
  const plan = useMemo(() => planChapters(project, timeline, doc.chapterNames), [project, timeline, doc.chapterNames]);
  const used = useMemo(() => usedAssets(timeline, assets), [timeline, assets]);
  const credits = useMemo(() => used.map(creditLine).filter((c): c is string => !!c), [used]);
  const description = useMemo(() => buildDescription(doc, plan, credits), [doc, plan, credits]);
  const hasSource = !!(script.topic.trim() || script.text.trim());
  const aiInput = { brief: briefOf(project), settings: script.settings, topic: script.topic, script: script.text.slice(0, 20000) };

  useEffect(() => {
    if (!useAssets.getState().loaded) void useAssets.getState().load();
    // First visit: store the seeded document so later visits keep edits.
    if (!project.seo) void useProjects.getState().update(project.id, { seo: external });
    const onHide = () => void flush();
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch: Partial<SeoDoc>) => update((d) => ({ ...d, ...patch }));
  const licenceProblems = used.filter((a) => !a.license || a.license.kind === "unknown" || licenseInfo(a.license.kind).monetizable === false);
  const missingCredit = used.filter((a) => a.license && licenseInfo(a.license.kind).needsCredit && !creditLine(a));

  return (
    <Page>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <BackToProject project={project} />
          <h1 className="mt-1.5 text-[26px] font-semibold tracking-tight text-ink-50">YouTube SEO</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-ink-400">Title, description, chapters, tags and hashtags, checked against YouTube&rsquo;s published limits. The checks are rules and conventions, not predictions of views or ranking.</p>
        </div>
        <span className={cx("text-[12px]", saveState === "error" ? "text-rose-400" : "text-ink-500")} role="status">
          {SAVE_LABEL[saveState]}
        </span>
      </div>

      {!available && <AiSetupNotice compact className="mb-5" />}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Section title="Search phrase" description="What a viewer would type to find this video. Titles and the description are checked for it.">
            <Input aria-label="Search phrase" value={doc.keyword} onChange={(e) => set({ keyword: e.target.value.slice(0, 120) })} placeholder="e.g. ancient cities underground" />
            {doc.tags.length > 0 && !doc.keyword && (
              <div className="flex flex-wrap gap-1.5">
                {doc.tags.slice(0, 6).map((t) => (
                  <button key={t} type="button" onClick={() => set({ keyword: t })} className="rounded-full border border-ink-700 px-2 py-0.5 text-[12px] text-ink-300 hover:border-ember-500">
                    {t}
                  </button>
                ))}
              </div>
            )}
          </Section>

          <TitleSection doc={doc} set={set} available={available && hasSource} aiInput={aiInput} />

          <Section
            title="Summary"
            description="The opening of the description. The first lines show above “…more”."
            actions={<SummaryAi available={available && hasSource} aiInput={aiInput} onResult={(text) => set({ summary: text })} hasText={!!doc.summary.trim()} />}
          >
            <Textarea aria-label="Summary" rows={7} value={doc.summary} onChange={(e) => set({ summary: e.target.value.slice(0, 6000) })} placeholder="Two lines on what the video is about, then a short paragraph." />
          </Section>

          <ChapterSection project={project} plan={plan} doc={doc} set={set} />

          <Section title="Links and extras" description="Anything after the chapters: links, social accounts, sponsor notes.">
            <Textarea aria-label="Links and extras" rows={4} value={doc.footer} onChange={(e) => set({ footer: e.target.value.slice(0, 6000) })} placeholder={"Subscribe: https://youtube.com/@yourchannel\nSources: …"} />
          </Section>

          <TagSection doc={doc} set={set} available={available && hasSource} aiInput={aiInput} />
        </div>

        <div className="space-y-5 xl:sticky xl:top-4 xl:self-start">
          <Section
            title="Description"
            description="Assembled from the sections on the left. Copy it into YouTube Studio; publishing from here arrives in a later phase."
            actions={
              <Button size="sm" variant="primary" icon={<Copy className="size-3.5" />} onClick={() => void copyText(description, "Description")} disabled={!description.trim()}>
                Copy
              </Button>
            }
          >
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-300">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={doc.includeChapters} onChange={(e) => set({ includeChapters: e.target.checked })} className="size-4 accent-[var(--color-ember-500)]" />
                Chapters
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={doc.includeCredits} onChange={(e) => set({ includeCredits: e.target.checked })} className="size-4 accent-[var(--color-ember-500)]" />
                Credits ({credits.length})
              </label>
            </div>
            <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-lg border border-ink-800 bg-ink-950 p-3 font-sans text-[13px] leading-relaxed text-ink-200">{description || <span className="text-ink-500">Nothing yet.</span>}</pre>
            <Checks items={descriptionChecks(description, doc.keyword)} />
            <p className="text-[11.5px] text-ink-500">
              {[...description].length.toLocaleString()} / {DESCRIPTION_MAX.toLocaleString()} characters
            </p>
          </Section>

          <Section title="Credits and licences" description="From the licence set on each image, clip and sound used in the edit.">
            {!timeline ? (
              <p className="text-[12.5px] text-ink-400">
                Credits are collected from the edit.{" "}
                <Link href={`/editor/${project.id}`} className="text-ember-400 hover:underline">
                  Assemble it in the Video Editor
                </Link>
                .
              </p>
            ) : used.length === 0 ? (
              <p className="text-[12.5px] text-ink-400">The edit uses no library media yet.</p>
            ) : (
              <>
                {credits.length > 0 ? (
                  <ul className="space-y-1 text-[12.5px] text-ink-200">
                    {credits.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[12.5px] text-ink-400">None of the {used.length} files used needs a credit.</p>
                )}
                {(licenceProblems.length > 0 || missingCredit.length > 0) && (
                  <ul className="space-y-1">
                    {licenceProblems.map((a) => (
                      <li key={a.id} className={cx("flex gap-2 text-[12px]", licenseInfo(a.license?.kind).monetizable === false ? "text-rose-400" : "text-amber-400")}>
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                        <span>
                          “{a.name}”: {licenseInfo(a.license?.kind).monetizable === false ? "non-commercial licence — not allowed in a monetised video." : "licence not set."}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-[11.5px] text-ink-500">
                  Set licences in the{" "}
                  <Link href="/assets" className="text-ember-400 hover:underline">
                    Asset Library
                  </Link>{" "}
                  or{" "}
                  <Link href={`/audio/${project.id}`} className="text-ember-400 hover:underline">
                    Music &amp; Sound
                  </Link>
                  .
                </p>
              </>
            )}
          </Section>
        </div>
      </div>
    </Page>
  );
}

/* ----------------------------------- Title ----------------------------------- */

function parseItems(text: string): string[] {
  const raw = (parseModelJson(text) as { items?: unknown }).items;
  if (!Array.isArray(raw)) return [];
  return raw.map((x) => (x && typeof x === "object" && typeof (x as { text?: unknown }).text === "string" ? (x as { text: string }).text.trim() : "")).filter(Boolean);
}

type AiInput = TaskInputs["script.tags"];

function TitleSection({ doc, set, available, aiInput }: { doc: SeoDoc; set: (p: Partial<SeoDoc>) => void; available: boolean; aiInput: AiInput }) {
  const ai = useAiTask();
  const [draft, setDraft] = useState("");
  const run = async () => {
    const r = await ai.run("script.titles", { ...aiInput, count: 8 });
    if (!r) return;
    try {
      const items = parseItems(r.text).filter((t) => !doc.titleOptions.includes(t));
      if (!items.length) throw new Error("The model returned no new titles. Try again.");
      set({ titleOptions: [...doc.titleOptions, ...items].slice(0, 30) });
    } catch (e) {
      ai.fail(e instanceof Error ? e.message : "Could not read the model's response.");
    }
  };
  const addOption = () => {
    const t = draft.trim().slice(0, TITLE_MAX * 2);
    if (!t || doc.titleOptions.includes(t)) return;
    set({ titleOptions: [...doc.titleOptions, t] });
    setDraft("");
  };
  return (
    <Section
      title="Title"
      description="Compare options side by side; each is checked the same way."
      actions={
        <Button size="sm" variant="secondary" icon={<Sparkles className="size-3.5" />} onClick={() => void run()} disabled={!available || ai.running}>
          Suggest titles
        </Button>
      }
    >
      <Field label="Video title" htmlFor="seo-title" hint={`${doc.title.trim().length}/${TITLE_MAX}`}>
        <Input id="seo-title" value={doc.title} onChange={(e) => set({ title: e.target.value.slice(0, 300) })} />
      </Field>
      <Checks items={titleChecks(doc.title, doc.keyword)} />
      <AiRunStatus state={ai} onStop={ai.stop} onRetry={() => void run()} />
      {doc.titleOptions.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-ink-500">Options</h3>
          <ul className="space-y-2">
            {doc.titleOptions.map((t) => {
              const checks = titleChecks(t, doc.keyword);
              const errors = checks.filter((c) => c.level === "error").length;
              const warns = checks.filter((c) => c.level === "warn").length;
              const chosen = t === doc.title.trim();
              return (
                <li key={t} className={cx("rounded-lg border p-2.5", chosen ? "border-ember-500/60 bg-ink-850" : "border-ink-800")}>
                  <div className="flex items-start gap-2">
                    <p className="min-w-0 flex-1 text-[13px] text-ink-100">{t}</p>
                    {chosen ? (
                      <Badge tone="ember">Current title</Badge>
                    ) : (
                      <Button size="sm" variant="ghost" icon={<Star className="size-3.5" />} onClick={() => set({ title: t })}>
                        Use
                      </Button>
                    )}
                    <IconButton label={`Remove option “${t}”`} onClick={() => set({ titleOptions: doc.titleOptions.filter((x) => x !== t) })} className="size-7">
                      <Trash2 className="size-3.5" />
                    </IconButton>
                  </div>
                  <p className="mt-1 text-[11.5px] text-ink-500">
                    {[...t].length} characters
                    {errors > 0 && <span className="text-rose-400"> · {errors} problem{errors === 1 ? "" : "s"}</span>}
                    {warns > 0 && <span className="text-amber-400"> · {warns} warning{warns === 1 ? "" : "s"}</span>}
                    {doc.keyword.trim() && !checks.some((c) => c.text.startsWith("Doesn't contain")) && <span className="text-sage-400"> · has the search phrase</span>}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="flex gap-2">
        <Input aria-label="Add a title option" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addOption()} placeholder="Write another option to compare" />
        <Button variant="secondary" icon={<Plus className="size-3.5" />} onClick={addOption} disabled={!draft.trim()}>
          Add
        </Button>
      </div>
    </Section>
  );
}

function SummaryAi({ available, aiInput, onResult, hasText }: { available: boolean; aiInput: AiInput; onResult: (text: string) => void; hasText: boolean }) {
  const ai = useAiTask();
  const [proposal, setProposal] = useState<string | null>(null);
  const run = async () => {
    setProposal(null);
    const r = await ai.run("script.description", aiInput);
    if (!r) return;
    // Its chapters are placeholders; real ones come from the edit.
    const text = stripChapters(r.text).trim();
    if (!text) return ai.fail("The model returned an empty description. Try again.");
    if (hasText) setProposal(text);
    else onResult(text);
  };
  return (
    <div className="flex flex-col items-end gap-2">
      <Button size="sm" variant="secondary" icon={<Sparkles className="size-3.5" />} onClick={() => void run()} disabled={!available || ai.running}>
        Write with AI
      </Button>
      <AiRunStatus state={ai} onStop={ai.stop} onRetry={() => void run()} />
      {proposal && (
        <div className="w-full max-w-md rounded-lg border border-ink-700 bg-ink-850 p-2 text-left text-[12px] text-ink-300">
          <p className="mb-1 font-medium text-ink-100">Replace the current summary?</p>
          <p className="line-clamp-4 whitespace-pre-wrap">{proposal}</p>
          <div className="mt-2 flex gap-1.5">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                onResult(proposal);
                setProposal(null);
              }}
            >
              Replace
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setProposal(null)}>
              Keep mine
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------- Chapters ---------------------------------- */

function ChapterSection({ project, plan, doc, set }: { project: Project; plan: ReturnType<typeof planChapters>; doc: SeoDoc; set: (p: Partial<SeoDoc>) => void }) {
  const long = plan.chapters.some((c) => c.start >= 3600);
  return (
    <Section
      title="Chapters"
      description={
        plan.source === "edit" ? (
          "Start times come from the edit: where each storyboard scene begins on the timeline."
        ) : plan.source === "estimate" ? (
          <>
            Estimated from storyboard scene lengths.{" "}
            <Link href={`/editor/${project.id}`} className="text-ember-400 hover:underline">
              Assemble the edit
            </Link>{" "}
            for exact times.
          </>
        ) : (
          "Made from the storyboard's scenes."
        )
      }
    >
      {plan.chapters.length > 0 && (
        <ol className="space-y-1.5">
          {plan.chapters.map((c) => (
            <li key={c.key} className="flex items-center gap-2">
              <span className="w-14 shrink-0 font-mono text-[12.5px] text-ink-400">{timestamp(c.start, long)}</span>
              <Input aria-label={`Chapter name at ${timestamp(c.start, long)}`} value={c.name} onChange={(e) => set({ chapterNames: { ...doc.chapterNames, [c.key]: e.target.value.slice(0, 100) } })} className="h-8 text-[13px]" />
              {doc.chapterNames[c.key] !== undefined && (
                <IconButton
                  label="Use the scene title again"
                  onClick={() => {
                    const next = { ...doc.chapterNames };
                    delete next[c.key];
                    set({ chapterNames: next });
                  }}
                  className="size-7"
                >
                  <X className="size-3.5" />
                </IconButton>
              )}
            </li>
          ))}
        </ol>
      )}
      {plan.merged > 0 && <p className="text-[12px] text-ink-400">{plan.merged} short scene{plan.merged === 1 ? " was" : "s were"} merged with a neighbouring chapter, because YouTube needs each chapter to be at least 10 seconds. A merged chapter keeps the name of its longer part.</p>}
      <Checks items={plan.problems.map((text) => ({ level: "warn" as const, text }))} />
      {plan.problems.length > 0 && plan.chapters.length > 0 && <p className="text-[11.5px] text-ink-500">Chapters are left out of the description until there are enough.</p>}
    </Section>
  );
}

/* ------------------------------------ Tags ------------------------------------ */

function TagSection({ doc, set, available, aiInput }: { doc: SeoDoc; set: (p: Partial<SeoDoc>) => void; available: boolean; aiInput: AiInput }) {
  const ai = useAiTask();
  const [tagDraft, setTagDraft] = useState("");
  const [hashDraft, setHashDraft] = useState("");
  const [fresh, setFresh] = useState<{ hashtags: string[]; keywords: string[] } | null>(null);
  const used = tagsLength(doc.tags);

  const addTags = (raw: string) => {
    const items = raw
      .split(/[,\n]/)
      .map((t) => t.trim().replace(/[<>]/g, ""))
      .filter(Boolean);
    const have = new Set(doc.tags.map((t) => t.toLowerCase()));
    const next = [...doc.tags];
    for (const t of items) {
      if (have.has(t.toLowerCase())) continue;
      have.add(t.toLowerCase());
      next.push(t.slice(0, 100));
    }
    set({ tags: next });
  };
  const addHashtags = (raw: string) => {
    const items = raw.split(/[\s,]+/).map(normalizeHashtag).filter(Boolean);
    const have = new Set(doc.hashtags.map((t) => t.toLowerCase()));
    const next = [...doc.hashtags];
    for (const h of items) {
      if (have.has(h.toLowerCase())) continue;
      have.add(h.toLowerCase());
      next.push(h);
    }
    set({ hashtags: next });
  };
  const run = async () => {
    setFresh(null);
    const r = await ai.run("script.tags", aiInput);
    if (!r) return;
    try {
      const j = parseModelJson(r.text) as { hashtags?: unknown; keywords?: unknown };
      const clean = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()) : []);
      const hashtags = clean(j.hashtags).map(normalizeHashtag).filter((h) => h && !doc.hashtags.includes(h));
      const keywords = clean(j.keywords).filter((k) => !doc.tags.some((t) => t.toLowerCase() === k.toLowerCase()));
      if (!hashtags.length && !keywords.length) throw new Error("No new suggestions. Try again.");
      setFresh({ hashtags, keywords });
    } catch (e) {
      ai.fail(e instanceof Error ? e.message : "Could not read the model's response.");
    }
  };

  return (
    <Section
      title="Tags and hashtags"
      description="Tags go in YouTube Studio's Tags field; hashtags go at the end of the description."
      actions={
        <Button size="sm" variant="secondary" icon={<Sparkles className="size-3.5" />} onClick={() => void run()} disabled={!available || ai.running}>
          Suggest
        </Button>
      }
    >
      <AiRunStatus state={ai} onStop={ai.stop} onRetry={() => void run()} />
      {fresh && (
        <div className="rounded-lg border border-ink-700 bg-ink-850 p-3">
          <p className="mb-2 text-[12px] text-ink-400">Suggestions — click to add. No search-volume figures are claimed.</p>
          <div className="flex flex-wrap gap-1.5">
            {fresh.hashtags.map((h) => (
              <button key={h} type="button" onClick={() => (addHashtags(h), setFresh({ ...fresh, hashtags: fresh.hashtags.filter((x) => x !== h) }))} className="rounded-full border border-azure-400/40 px-2 py-0.5 text-[12px] text-azure-400 hover:bg-azure-900">
                + {h}
              </button>
            ))}
            {fresh.keywords.map((k) => (
              <button key={k} type="button" onClick={() => (addTags(k), setFresh({ ...fresh, keywords: fresh.keywords.filter((x) => x !== k) }))} className="rounded-full border border-ink-600 px-2 py-0.5 text-[12px] text-ink-200 hover:bg-ink-800">
                + {k}
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                addTags(fresh.keywords.join(","));
                addHashtags(fresh.hashtags.join(" "));
                setFresh(null);
              }}
            >
              Add all
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setFresh(null)}>
              Dismiss
            </Button>
          </div>
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <h3 className="text-[13px] font-medium text-ink-200">Tags</h3>
          <div className="flex items-center gap-2">
            <span className={cx("font-mono text-[11.5px]", used > TAGS_MAX ? "text-rose-400" : "text-ink-500")}>
              {used}/{TAGS_MAX}
            </span>
            <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => void copyText(doc.tags.join(", "), "Tags")} disabled={!doc.tags.length}>
              Copy
            </Button>
          </div>
        </div>
        <div className="mb-1.5 h-1.5 overflow-hidden rounded-full bg-ink-800" aria-hidden>
          <div className={cx("h-full rounded-full", used > TAGS_MAX ? "bg-rose-400" : "bg-ember-500")} style={{ width: `${Math.min(100, (used / TAGS_MAX) * 100)}%` }} />
        </div>
        <TagList items={doc.tags} onRemove={(t) => set({ tags: doc.tags.filter((x) => x !== t) })} />
        <Input
          aria-label="Add tags"
          className="mt-2"
          value={tagDraft}
          onChange={(e) => setTagDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              addTags(tagDraft);
              setTagDraft("");
            }
          }}
          onBlur={() => tagDraft.trim() && (addTags(tagDraft), setTagDraft(""))}
          placeholder="Add tags, separated by commas"
        />
        <Checks items={tagChecks(doc.tags)} />
      </div>

      <div>
        <h3 className="mb-1.5 text-[13px] font-medium text-ink-200">Hashtags</h3>
        <TagList items={doc.hashtags} tone="azure" onRemove={(t) => set({ hashtags: doc.hashtags.filter((x) => x !== t) })} />
        <Input
          aria-label="Add hashtags"
          className="mt-2"
          value={hashDraft}
          onChange={(e) => setHashDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "," || e.key === " ") {
              e.preventDefault();
              addHashtags(hashDraft);
              setHashDraft("");
            }
          }}
          onBlur={() => hashDraft.trim() && (addHashtags(hashDraft), setHashDraft(""))}
          placeholder="#hashtag"
        />
        <Checks items={hashtagChecks(doc.hashtags)} />
      </div>
    </Section>
  );
}

function TagList({ items, onRemove, tone = "neutral" }: { items: string[]; onRemove: (t: string) => void; tone?: "neutral" | "azure" }) {
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((t) => (
        <li key={t}>
          <button type="button" onClick={() => onRemove(t)} aria-label={`Remove ${t}`} className="group">
            <Badge tone={tone} className="group-hover:border-rose-400/40">
              {t}
              <X className="size-3 opacity-50 group-hover:opacity-100" />
            </Badge>
          </button>
        </li>
      ))}
    </ul>
  );
}
