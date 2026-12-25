"use client";

import type { AiErrorCode, StreamEvent, TaskId, TaskInputs, TextProviderId } from "./protocol";

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode | "network" | "aborted",
    message: string,
  ) {
    super(message);
  }
}

export interface RunMeta {
  provider: TextProviderId;
  providerName: string;
  model: string;
}

export interface RunResult extends RunMeta {
  text: string;
  stopReason: "complete" | "length" | "other";
  usage?: { inputTokens?: number; outputTokens?: number };
}

export interface RunOptions {
  provider?: TextProviderId;
  signal?: AbortSignal;
  onStart?: (meta: RunMeta) => void;
  /** Called with the full text so far after each chunk. */
  onText?: (text: string) => void;
}

/** Runs a server-defined AI task and streams its text. Throws AiError. */
export async function runTask<T extends TaskId>(task: T, input: TaskInputs[T], opts: RunOptions = {}): Promise<RunResult> {
  let res: Response;
  try {
    res = await fetch("/api/ai/text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task, input, provider: opts.provider }),
      signal: opts.signal,
    });
  } catch (e) {
    if (opts.signal?.aborted) throw new AiError("aborted", "Stopped.");
    throw new AiError("network", e instanceof Error ? `Could not reach the studio server: ${e.message}` : "Could not reach the studio server.");
  }

  if (!res.ok || !res.body) {
    let message = `The AI request failed (HTTP ${res.status}).`;
    let code: AiErrorCode = "provider_error";
    try {
      const j = (await res.json()) as { code?: AiErrorCode; message?: string };
      if (j.message) message = j.message;
      if (j.code) code = j.code;
    } catch {
      /* not JSON */
    }
    throw new AiError(code, message);
  }

  let meta: RunMeta | null = null;
  let text = "";
  let done: Extract<StreamEvent, { type: "done" }> | null = null;

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const handle = (line: string) => {
    if (!line.trim()) return;
    let ev: StreamEvent;
    try {
      ev = JSON.parse(line) as StreamEvent;
    } catch {
      return;
    }
    if (ev.type === "start") {
      meta = { provider: ev.provider, providerName: ev.providerName, model: ev.model };
      opts.onStart?.(meta);
    } else if (ev.type === "text") {
      text += ev.text;
      opts.onText?.(text);
    } else if (ev.type === "done") {
      done = ev;
    } else if (ev.type === "error") {
      throw new AiError(ev.code, ev.message);
    }
  };

  try {
    while (true) {
      const { value, done: finished } = await reader.read();
      if (finished) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        handle(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
      }
    }
    handle(buffer + decoder.decode());
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (opts.signal?.aborted) throw new AiError("aborted", "Stopped.");
    throw new AiError("network", "The connection to the server dropped before the response finished.");
  }

  const m = meta as RunMeta | null;
  const d = done as Extract<StreamEvent, { type: "done" }> | null;
  if (!m) throw new AiError("provider_error", "The server returned an empty response.");
  if (!d) throw new AiError("provider_error", "The response ended before the model finished. Try again.");
  return { ...m, text, stopReason: d.stopReason, usage: d.usage };
}

/**
 * Parses JSON from model output. Tolerates code fences and leading/trailing
 * prose, which some providers add despite instructions.
 */
export function parseModelJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new AiError("provider_error", "The model's response was not valid JSON. Try again, or switch to a model that follows structured output better.");
  }
}
