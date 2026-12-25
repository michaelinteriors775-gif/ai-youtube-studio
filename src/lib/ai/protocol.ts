/**
 * Wire protocol between the browser and `/api/ai/text`.
 *
 * The browser never builds prompts and never sees credentials: it names a task
 * and sends that task's input. The server builds the prompt, picks the
 * provider and streams newline-delimited JSON events back.
 */

export const TEXT_PROVIDER_IDS = ["anthropic", "openai-compatible", "ollama"] as const;
export type TextProviderId = (typeof TEXT_PROVIDER_IDS)[number];

export function isTextProviderId(v: unknown): v is TextProviderId {
  return typeof v === "string" && (TEXT_PROVIDER_IDS as readonly string[]).includes(v);
}

/* --------------------------------- Task inputs -------------------------------- */

export interface ScriptSettings {
  format: string;
  /** Target runtime in minutes (decimals allowed for Shorts, e.g. 0.75). */
  durationMin: number;
  tone: string;
  audience: string;
  style: string;
  language: string;
  /** Narration pace used for runtime estimates. */
  wordsPerMinute: number;
}

export interface ProjectBrief {
  name: string;
  niche: string;
  description: string;
}

export type TransformMode = "rewrite" | "expand" | "shorten" | "simplify" | "punchier" | "tone";

export interface StoryboardCharacterInput {
  id: string;
  name: string;
  appearance: string;
}

export interface SceneInput {
  title: string;
  narration: string;
  visual: string;
  imagePrompt: string;
  animationPrompt: string;
  animationStyle: string;
  durationSec: number;
  camera: string;
  music: string;
  sfx: string;
  characterIds: string[];
}

export type SceneField = Exclude<keyof SceneInput, "characterIds" | "narration">;

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface TaskInputs {
  "script.ideas": { brief: ProjectBrief; settings: ScriptSettings; count: number; avoid: string[]; direction: string };
  "script.research": { brief: ProjectBrief; settings: ScriptSettings; topic: string };
  "script.generate": { brief: ProjectBrief; settings: ScriptSettings; topic: string; structure: string; notes: string };
  "script.transform": { settings: ScriptSettings; mode: TransformMode; text: string; context: string; instruction: string };
  "script.hooks": { brief: ProjectBrief; settings: ScriptSettings; topic: string; script: string; count: number };
  "script.outros": { brief: ProjectBrief; settings: ScriptSettings; topic: string; script: string; count: number };
  "script.titles": { brief: ProjectBrief; settings: ScriptSettings; topic: string; script: string; count: number };
  "script.description": { brief: ProjectBrief; settings: ScriptSettings; topic: string; script: string };
  "script.tags": { brief: ProjectBrief; settings: ScriptSettings; topic: string; script: string };
  "storyboard.generate": {
    brief: ProjectBrief;
    settings: ScriptSettings;
    script: string;
    visualStyle: string;
    aspect: string;
    characters: StoryboardCharacterInput[];
    targetScenes: number;
  };
  "storyboard.scene": {
    brief: ProjectBrief;
    visualStyle: string;
    aspect: string;
    characters: StoryboardCharacterInput[];
    scene: SceneInput;
    previous: string;
    next: string;
    fields: SceneField[];
    instruction: string;
  };
  "assistant.chat": { context: string; messages: ChatTurn[] };
}

export type TaskId = keyof TaskInputs;

export const TASK_IDS = [
  "script.ideas",
  "script.research",
  "script.generate",
  "script.transform",
  "script.hooks",
  "script.outros",
  "script.titles",
  "script.description",
  "script.tags",
  "storyboard.generate",
  "storyboard.scene",
  "assistant.chat",
] as const satisfies readonly TaskId[];

export function isTaskId(v: unknown): v is TaskId {
  return typeof v === "string" && (TASK_IDS as readonly string[]).includes(v);
}

export interface TextRequest<T extends TaskId = TaskId> {
  task: T;
  input: TaskInputs[T];
  /** Preferred provider. If omitted the server uses the first configured one. */
  provider?: TextProviderId;
}

/* -------------------------------- Stream events ------------------------------- */

export type StreamEvent =
  | { type: "start"; provider: TextProviderId; providerName: string; model: string }
  | { type: "text"; text: string }
  | {
      type: "done";
      stopReason: "complete" | "length" | "other";
      usage?: { inputTokens?: number; outputTokens?: number };
    }
  | { type: "error"; code: AiErrorCode; message: string };

export type AiErrorCode =
  | "not_configured"
  | "bad_request"
  | "auth"
  | "rate_limited"
  | "overloaded"
  | "refused"
  | "unreachable"
  | "provider_error"
  | "forbidden";
