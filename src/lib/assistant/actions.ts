/**
 * Actions the AI Assistant may propose. The model writes them as fenced
 * ```kiln-action JSON blocks; the studio validates each one against this
 * allowlist and shows it as a card. Nothing runs until the user presses Apply.
 */

import { PROJECT_STATUSES, VIDEO_FORMATS, type ProjectStatus, type VideoFormat } from "@/lib/types";

export type AssistantAction =
  | { type: "rename_project"; name: string }
  | { type: "set_status"; status: ProjectStatus }
  | { type: "set_target_date"; date: string | null }
  | { type: "update_description"; description: string }
  | { type: "set_niche"; niche: string }
  | { type: "append_notes"; text: string }
  | { type: "replace_script"; text: string }
  | { type: "append_script"; text: string }
  | { type: "create_project"; name: string; format: VideoFormat; niche: string; description: string };

export const PROJECT_ACTIONS = new Set<AssistantAction["type"]>(["rename_project", "set_status", "set_target_date", "update_description", "set_niche", "append_notes", "replace_script", "append_script"]);

export type Segment = { kind: "text"; text: string } | { kind: "action"; index: number; action: AssistantAction | null; raw: string } | { kind: "pending" };

const FENCE = /```kiln-action[^\S\n]*\n([\s\S]*?)```/g;

/** Splits assistant output into prose and action blocks (index = order of the block in the message). */
export function splitMessage(content: string, streaming = false): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  let index = 0;
  for (const m of content.matchAll(FENCE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ kind: "text", text: content.slice(last, at) });
    out.push({ kind: "action", index: index++, action: parseAction(m[1]), raw: m[1].trim() });
    last = at + m[0].length;
  }
  let rest = content.slice(last);
  const open = rest.indexOf("```kiln-action");
  if (open >= 0) {
    // An unfinished block: hide its partial JSON.
    if (rest.slice(0, open).trim()) out.push({ kind: "text", text: rest.slice(0, open) });
    if (streaming) out.push({ kind: "pending" });
    rest = "";
  }
  if (rest.trim()) out.push({ kind: "text", text: rest });
  return out;
}

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.slice(0, max) : null);

export function parseAction(json: string): AssistantAction | null {
  let v: Record<string, unknown>;
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    v = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (v.type) {
    case "rename_project": {
      const name = str(v.name, 200);
      return name ? { type: "rename_project", name: name.trim() } : null;
    }
    case "set_status":
      return PROJECT_STATUSES.some((s) => s.id === v.status) ? { type: "set_status", status: v.status as ProjectStatus } : null;
    case "set_target_date": {
      if (v.date === null) return { type: "set_target_date", date: null };
      if (typeof v.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return null;
      const d = new Date(`${v.date}T00:00:00`);
      return Number.isNaN(d.getTime()) ? null : { type: "set_target_date", date: v.date };
    }
    case "update_description": {
      const description = typeof v.description === "string" ? v.description.slice(0, 5000) : null;
      return description !== null ? { type: "update_description", description } : null;
    }
    case "set_niche": {
      const niche = typeof v.niche === "string" ? v.niche.slice(0, 200) : null;
      return niche !== null ? { type: "set_niche", niche } : null;
    }
    case "append_notes": {
      const text = str(v.text, 20000);
      return text ? { type: "append_notes", text } : null;
    }
    case "replace_script":
    case "append_script": {
      const text = str(v.text, 100000);
      return text ? { type: v.type, text } : null;
    }
    case "create_project": {
      const name = str(v.name, 200);
      if (!name) return null;
      const format = VIDEO_FORMATS.some((f) => f.id === v.format) ? (v.format as VideoFormat) : "long-form";
      return { type: "create_project", name: name.trim(), format, niche: typeof v.niche === "string" ? v.niche.slice(0, 200) : "", description: typeof v.description === "string" ? v.description.slice(0, 5000) : "" };
    }
    default:
      return null;
  }
}

export const ACTION_LABELS: Record<AssistantAction["type"], string> = {
  rename_project: "Rename project",
  set_status: "Change status",
  set_target_date: "Set target date",
  update_description: "Update description",
  set_niche: "Set niche",
  append_notes: "Add to notes",
  replace_script: "Replace script",
  append_script: "Add to script",
  create_project: "Create project",
};
