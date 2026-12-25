"use client";

import { useCallback, useRef, useState } from "react";
import { AiError, runTask, type RunMeta, type RunResult } from "./client";
import type { TaskId, TaskInputs } from "./protocol";
import { useTextProviders } from "./useTextProviders";

export type AiStatus = "idle" | "running" | "done" | "error" | "stopped";

export interface AiTaskState {
  status: AiStatus;
  text: string;
  error: string | null;
  errorCode: string | null;
  meta: RunMeta | null;
  result: RunResult | null;
}

const initial: AiTaskState = { status: "idle", text: "", error: null, errorCode: null, meta: null, result: null };

/**
 * One streaming AI task at a time, with stop/reset. The run is not aborted when
 * the component is hidden by route-level <Activity>, so leaving the page and
 * coming back keeps the result.
 */
export function useAiTask() {
  const { active } = useTextProviders();
  const providerId = active?.id as RunMeta["provider"] | undefined;
  const [state, setState] = useState<AiTaskState>(initial);
  const controller = useRef<AbortController | null>(null);

  const run = useCallback(
    async <T extends TaskId>(task: T, input: TaskInputs[T]): Promise<RunResult | null> => {
      controller.current?.abort();
      const ac = new AbortController();
      controller.current = ac;
      setState({ ...initial, status: "running" });
      try {
        const result = await runTask(task, input, {
          provider: providerId,
          signal: ac.signal,
          onStart: (meta) => setState((s) => ({ ...s, meta })),
          onText: (text) => setState((s) => (controller.current === ac ? { ...s, text } : s)),
        });
        if (controller.current !== ac) return null;
        setState((s) => ({ ...s, status: "done", text: result.text, result }));
        return result;
      } catch (e) {
        if (controller.current !== ac) return null;
        const err = e instanceof AiError ? e : new AiError("provider_error", "Something went wrong.");
        setState((s) => ({ ...s, status: err.code === "aborted" ? "stopped" : "error", error: err.code === "aborted" ? null : err.message, errorCode: err.code }));
        return null;
      } finally {
        if (controller.current === ac) controller.current = null;
      }
    },
    [providerId],
  );

  const stop = useCallback(() => controller.current?.abort(), []);
  const reset = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setState(initial);
  }, []);
  /** Marks a successful result as an error (e.g. JSON that failed validation). */
  const fail = useCallback((message: string) => setState((s) => ({ ...s, status: "error", error: message, errorCode: "invalid_output" })), []);

  return { ...state, running: state.status === "running", run, stop, reset, fail };
}
