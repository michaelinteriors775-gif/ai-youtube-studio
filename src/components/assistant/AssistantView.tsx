"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowUp, Eye, RotateCcw, Sparkles, Square, Trash2 } from "lucide-react";
import { AiSetupNotice, ProviderPicker } from "@/components/ai";
import { Button, Dialog, Page, Panel, Select, Spinner, Textarea } from "@/components/ui";
import { AiError, runTask } from "@/lib/ai/client";
import type { ChatTurn, TextProviderId } from "@/lib/ai/protocol";
import { useTextProviders } from "@/lib/ai/useTextProviders";
import { ACTION_LABELS, splitMessage, type AssistantAction } from "@/lib/assistant/actions";
import { buildAssistantContext } from "@/lib/assistant/context";
import { normalizeScript } from "@/lib/docs";
import { cx, newId } from "@/lib/format";
import type { ChatMessage, Project } from "@/lib/types";
import { useClientDate } from "@/lib/useClientDate";
import { useAssets } from "@/stores/assets";
import { useProjects } from "@/stores/projects";
import { STUDIO_THREAD, useThreads } from "@/stores/threads";
import { toast } from "@/stores/toasts";
import { ActionCard } from "./ActionCard";
import { Markdown } from "./Markdown";

const LAST_THREAD_KEY = "kiln.assistantThread";

const PROJECT_PROMPTS = [
  "Plan this video from idea to upload, step by step.",
  "Review the script’s opening hook and suggest a stronger one.",
  "Which scenes or story beats are missing?",
  "Suggest a narration voice, music mood and animation style.",
];
const STUDIO_PROMPTS = ["Give me 5 video ideas for my channel and create a project for the best one.", "What should I work on next, based on my projects?", "How should I plan a weekly upload schedule?"];

export function AssistantView() {
  const params = useSearchParams();
  const requested = params.get("project");
  return <AssistantInner key={requested ?? "default"} requested={requested} />;
}

function AssistantInner({ requested }: { requested: string | null }) {
  const router = useRouter();
  const projects = useProjects((s) => s.projects);
  const loaded = useProjects((s) => s.loaded);
  const [chosen, setChosen] = useState<string | null>(requested);
  const [stored] = useState<string | null>(() => {
    try {
      return typeof localStorage === "undefined" ? null : localStorage.getItem(LAST_THREAD_KEY);
    } catch {
      return null;
    }
  });

  // Fall back to the last thread used, then the most recent project, then the general thread.
  const threadId = useMemo(() => {
    const valid = (id: string | null) => id === STUDIO_THREAD || (!!id && projects.some((p) => p.id === id));
    if (valid(chosen)) return chosen!;
    if (!loaded) return null;
    if (valid(stored)) return stored!;
    return projects[0]?.id ?? STUDIO_THREAD;
  }, [chosen, stored, projects, loaded]);

  const pick = (id: string) => {
    setChosen(id);
    try {
      localStorage.setItem(LAST_THREAD_KEY, id);
    } catch {
      /* ignore */
    }
    if (requested) router.replace("/assistant");
  };

  return (
    <Page className="flex max-w-[1100px] flex-col">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-4">
        <div>
          <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.18em] text-ink-400">Create</div>
          <h1 className="text-[28px] font-semibold tracking-tight text-ink-50">AI Assistant</h1>
          <p className="mt-1 max-w-2xl text-[14px] text-ink-300">Plans, reviews and suggestions with your project in view. Proposed changes wait for you to press Apply.</p>
        </div>
        <ProviderPicker />
      </header>
      {threadId ? (
        <Conversation key={threadId} threadId={threadId} onPick={pick} />
      ) : (
        <div className="h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" />
      )}
    </Page>
  );
}

interface Streaming {
  text: string;
  model: string | null;
}

function Conversation({ threadId, onPick }: { threadId: string; onPick: (id: string) => void }) {
  const projects = useProjects((s) => s.projects);
  const project = threadId === STUDIO_THREAD ? null : (projects.find((p) => p.id === threadId) ?? null);
  const thread = useThreads((s) => s.threads[threadId]);
  const loadThread = useThreads((s) => s.load);
  const setMessages = useThreads((s) => s.setMessages);
  const clearThread = useThreads((s) => s.clear);
  const threadError = useThreads((s) => s.error);
  const { active } = useTextProviders();
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState<Streaming | null>(null);
  const [error, setError] = useState<{ message: string; code: string } | null>(null);
  const [showContext, setShowContext] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const now = useClientDate();

  useEffect(() => {
    void loadThread(threadId);
  }, [threadId, loadThread]);

  // Stop a running reply if the page is left; the partial reply is kept.
  useEffect(() => () => controller.current?.abort(), []);

  const messages = useMemo(() => thread?.messages ?? [], [thread]);

  // Keep the view pinned to the newest message unless the user scrolled up.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, streaming?.text]);

  const contextText = () => buildAssistantContext(project, useProjects.getState().projects, useAssets.getState().assets, new Date());

  const toTurns = (list: ChatMessage[]): ChatTurn[] =>
    list.map((m) => {
      const outcomes = m.actions ? Object.entries(m.actions).map(([i, s]) => `action ${Number(i) + 1} ${s}`) : [];
      return { role: m.role, content: outcomes.length ? `${m.content}\n\n[Studio note: ${outcomes.join(", ")} by the creator.]` : m.content };
    });

  const reply = async (history: ChatMessage[]) => {
    setError(null);
    const ac = new AbortController();
    controller.current = ac;
    setStreaming({ text: "", model: null });
    stick.current = true;
    let partial = "";
    let model: string | null = null;
    try {
      const result = await runTask(
        "assistant.chat",
        { context: contextText(), messages: toTurns(history) },
        {
          provider: active?.id as TextProviderId | undefined,
          signal: ac.signal,
          onStart: (m) => {
            model = m.model;
            setStreaming((s) => (s ? { ...s, model: m.model } : s));
          },
          onText: (t) => {
            partial = t;
            setStreaming((s) => (s ? { ...s, text: t } : s));
          },
        },
      );
      await setMessages(threadId, (m) => [...m, { id: newId("msg"), role: "assistant", content: result.text, createdAt: Date.now(), model: result.model, incomplete: result.stopReason === "length" || undefined }]);
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError("provider_error", "Something went wrong.");
      if (partial.trim()) {
        await setMessages(threadId, (m) => [...m, { id: newId("msg"), role: "assistant", content: partial, createdAt: Date.now(), model: model ?? undefined, incomplete: true }]);
      }
      if (err.code !== "aborted") setError({ message: err.message, code: err.code });
    } finally {
      if (controller.current === ac) controller.current = null;
      setStreaming(null);
    }
  };

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || streaming) return;
    setInput("");
    const msg = userMessage(content);
    const history = [...messages, msg];
    await setMessages(threadId, () => history);
    await reply(history);
  };

  const retry = () => {
    if (streaming) return;
    // Drop a trailing partial reply, then answer the last user message again.
    let history = messages;
    if (history.at(-1)?.role === "assistant" && history.at(-1)?.incomplete) history = history.slice(0, -1);
    if (history.at(-1)?.role !== "user") return;
    void setMessages(threadId, () => history).then(() => reply(history));
  };

  const markAction = (msgId: string, index: number, status: "applied" | "dismissed") => setMessages(threadId, (m) => m.map((x) => (x.id === msgId ? { ...x, actions: { ...x.actions, [index]: status } } : x)));

  const applyAction = async (msgId: string, index: number, action: AssistantAction) => {
    const store = useProjects.getState();
    const current = project ? store.projects.find((p) => p.id === project.id) : null;
    try {
      switch (action.type) {
        case "create_project": {
          const p = await store.create({ name: action.name, format: action.format, niche: action.niche, description: action.description });
          await markAction(msgId, index, "applied");
          toast({ title: `Project “${p.name}” created.`, tone: "success", action: { label: "Open", run: () => onPick(p.id) } });
          return;
        }
        default:
          if (!current) throw new Error("This conversation has no project.");
      }
      const patch = await projectPatch(current, action, store.snapshot);
      await store.update(current.id, patch);
      await markAction(msgId, index, "applied");
      toast(`${ACTION_LABELS[action.type]}: done.`, "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not apply the change.", "error");
    }
  };

  const busy = !!streaming;
  const prompts = project ? PROJECT_PROMPTS : STUDIO_PROMPTS;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 items-center gap-2 text-[13px] text-ink-300">
          <span className="shrink-0">Conversation</span>
          <Select value={threadId} onChange={(e) => onPick(e.target.value)} className="h-9 w-auto min-w-0 max-w-[22rem]" disabled={busy}>
            <option value={STUDIO_THREAD}>Studio (no project)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </label>
        <div className="ml-auto flex items-center gap-1">
          <Button size="sm" variant="ghost" icon={<Eye className="size-3.5" />} onClick={() => setShowContext(true)}>
            What it can see
          </Button>
          <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} disabled={busy || messages.length === 0} onClick={() => setConfirmClear(true)}>
            Clear
          </Button>
        </div>
      </div>

      {!active && <AiSetupNotice className="mb-3" />}
      {threadError && <p className="mb-3 text-[13px] text-rose-400">{threadError}</p>}

      <Panel className="flex min-h-[60vh] flex-1 flex-col">
        <div
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          className="max-h-[calc(100dvh-20rem)] min-h-[45vh] flex-1 overflow-y-auto px-4 py-5 sm:px-6"
          aria-live="polite"
        >
          {!thread ? (
            <div className="flex h-40 items-center justify-center">
              <Spinner />
            </div>
          ) : messages.length === 0 && !streaming ? (
            <div className="mx-auto max-w-xl py-8 text-center">
              <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-ink-800 text-ember-400">
                <Sparkles className="size-5" />
              </div>
              <p className="mt-4 text-[15px] font-medium text-ink-100">{project ? `Ask about “${project.name}”` : "Ask about your channel or a new idea"}</p>
              <p className="mt-1 text-[13px] text-ink-400">{project ? "It can read this project’s details, script and storyboard." : "Pick a project above to give it that project’s script and storyboard."}</p>
              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                {prompts.map((p) => (
                  <button key={p} type="button" disabled={!active} onClick={() => void send(p)} className="rounded-xl border border-ink-800 bg-ink-850 px-3 py-2.5 text-left text-[13px] text-ink-200 transition-colors hover:border-ink-700 hover:bg-ink-800 disabled:opacity-50">
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ol className="space-y-5">
              {messages.map((m) => (
                <MessageView key={m.id} message={m} project={project} busy={busy} onApply={(i, a) => applyAction(m.id, i, a)} onDismiss={(i) => void markAction(m.id, i, "dismissed")} />
              ))}
              {streaming && (
                <li className="flex gap-3">
                  <Avatar />
                  <div className="min-w-0 flex-1">
                    {streaming.text ? <AssistantContent content={streaming.text} streaming project={project} busy /> : <p className="flex items-center gap-2 text-[13px] text-ink-400"><Spinner className="size-3.5" /> Thinking…</p>}
                  </div>
                </li>
              )}
            </ol>
          )}
          {error && (
            <div role="alert" className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-[#5a2224] bg-rose-900 px-3 py-2 text-[12.5px] text-rose-400">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1">{error.message}</span>
              {error.code === "not_configured" ? (
                <Link href="/settings#integrations" className="font-medium underline">
                  Settings
                </Link>
              ) : (
                <button type="button" onClick={retry} className="inline-flex items-center gap-1 font-medium hover:underline">
                  <RotateCcw className="size-3" /> Retry
                </button>
              )}
            </div>
          )}
        </div>

        <form
          className="border-t border-ink-800 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <div className="flex items-end gap-2">
            <Textarea
              aria-label="Message the assistant"
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              placeholder={active ? "Ask anything — Enter to send, Shift+Enter for a new line" : "Configure an AI provider to start"}
              disabled={!active}
              className="max-h-48 min-h-11 flex-1 resize-y"
            />
            {busy ? (
              <Button type="button" variant="secondary" icon={<Square className="size-3.5" />} onClick={() => controller.current?.abort()} className="h-11">
                Stop
              </Button>
            ) : (
              <Button type="submit" variant="primary" icon={<ArrowUp className="size-4" />} disabled={!active || !input.trim()} className="h-11" aria-label="Send">
                Send
              </Button>
            )}
          </div>
          <p className="mt-1.5 text-[11.5px] text-ink-500">Conversations are stored in this browser. Messages and the project context are sent to the selected AI provider.</p>
        </form>
      </Panel>

      <Dialog open={showContext} onClose={() => setShowContext(false)} title="What the assistant can see" description="This text is sent with every message, built fresh from your current data." size="lg">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg border border-ink-800 bg-ink-950/60 p-3 font-mono text-[12px] leading-5 text-ink-300">{showContext && now ? contextText() : ""}</pre>
      </Dialog>

      <Dialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear this conversation?"
        description="Messages in this conversation are deleted from this browser. Changes you already applied stay."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void clearThread(threadId);
                setError(null);
                setConfirmClear(false);
              }}
            >
              Clear conversation
            </Button>
          </>
        }
      />
    </>
  );
}

async function projectPatch(p: Project, action: AssistantAction, snapshot: (id: string, label: string) => Promise<void>): Promise<Partial<Project>> {
  const script = () => normalizeScript(p.script, p);
  switch (action.type) {
    case "rename_project":
      return { name: action.name };
    case "set_status":
      return { status: action.status };
    case "set_target_date":
      return { targetDate: action.date };
    case "update_description":
      return { description: action.description };
    case "set_niche":
      return { niche: action.niche };
    case "append_notes":
      return { notes: p.notes.trim() ? `${p.notes.replace(/\s+$/, "")}\n\n${action.text}` : action.text };
    case "replace_script":
      if (p.script?.text?.trim()) await snapshot(p.id, "Before assistant script");
      return { script: { ...script(), text: `${action.text.trim()}\n`, updatedAt: Date.now() } };
    case "append_script": {
      const s = script();
      return { script: { ...s, text: s.text.trim() ? `${s.text.replace(/\s+$/, "")}\n\n${action.text.trim()}\n` : `${action.text.trim()}\n`, updatedAt: Date.now() } };
    }
    default:
      return {};
  }
}

function Avatar({ user = false }: { user?: boolean }) {
  return (
    <span aria-hidden className={cx("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-semibold", user ? "bg-ink-700 text-ink-100" : "bg-ember-900 text-ember-300")}>
      {user ? "You" : <Sparkles className="size-3.5" />}
    </span>
  );
}

function MessageView({ message, project, busy, onApply, onDismiss }: { message: ChatMessage; project: Project | null; busy: boolean; onApply: (i: number, a: AssistantAction) => Promise<void>; onDismiss: (i: number) => void }) {
  if (message.role === "user") {
    return (
      <li className="flex gap-3">
        <Avatar user />
        <p className="min-w-0 flex-1 whitespace-pre-wrap pt-1 text-[14px] leading-relaxed text-ink-100">{message.content}</p>
      </li>
    );
  }
  return (
    <li className="flex gap-3">
      <Avatar />
      <div className="min-w-0 flex-1">
        <AssistantContent content={message.content} project={project} busy={busy} statuses={message.actions} onApply={onApply} onDismiss={onDismiss} />
        {message.incomplete && <p className="mt-1.5 text-[12px] text-amber-400">This reply was cut off.</p>}
      </div>
    </li>
  );
}

function AssistantContent({
  content,
  streaming = false,
  project,
  busy,
  statuses,
  onApply,
  onDismiss,
}: {
  content: string;
  streaming?: boolean;
  project: Project | null;
  busy: boolean;
  statuses?: Record<number, "applied" | "dismissed">;
  onApply?: (i: number, a: AssistantAction) => Promise<void>;
  onDismiss?: (i: number) => void;
}) {
  const segments = splitMessage(content, streaming);
  return (
    <div className="space-y-3">
      {segments.map((s, k) =>
        s.kind === "text" ? (
          <Markdown key={k} text={s.text} />
        ) : s.kind === "pending" ? (
          <p key={k} className="flex items-center gap-2 text-[12.5px] text-ink-400">
            <Spinner className="size-3.5" /> Preparing a proposed change…
          </p>
        ) : (
          <ActionCard
            key={k}
            action={s.action}
            raw={s.raw}
            status={statuses?.[s.index]}
            project={project}
            disabled={streaming || busy || !onApply}
            onApply={() => (onApply && s.action ? onApply(s.index, s.action) : Promise.resolve())}
            onDismiss={() => onDismiss?.(s.index)}
          />
        ),
      )}
    </div>
  );
}

function userMessage(content: string): ChatMessage {
  return { id: newId("msg"), role: "user", content, createdAt: Date.now() };
}
