import { composeImagePrompt } from "@/lib/docs";
import { formatDuration } from "@/lib/format";
import type { Project, StoryboardDoc } from "@/lib/types";

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function characterNames(board: StoryboardDoc, ids: string[]): string {
  return ids
    .map((id) => board.characters.find((c) => c.id === id)?.name)
    .filter(Boolean)
    .join("; ");
}

/** Spreadsheet-friendly shot list (UTF-8 with BOM so Excel detects the encoding). */
export function storyboardToCsv(board: StoryboardDoc, project: Project): string {
  const header = ["Scene", "Title", "Start", "Duration (s)", "Narration", "Visual", "Image prompt", "Animation prompt", "Animation style", "Camera", "Music", "SFX", "Characters", "Notes"];
  let t = 0;
  const rows = board.scenes.map((s, i) => {
    const start = formatDuration(t);
    t += s.durationSec;
    return [i + 1, s.title, start, s.durationSec, s.narration, s.visual, composeImagePrompt(s, board, project.exportSettings.aspect), s.animationPrompt, s.animationStyle, s.camera, s.music, s.sfx, characterNames(board, s.characterIds), s.notes];
  });
  return "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}

export function storyboardToMarkdown(board: StoryboardDoc, project: Project): string {
  const lines = [`# ${project.name} — storyboard`, ""];
  if (board.visualStyle.trim()) lines.push(`**Visual style:** ${board.visualStyle.trim()}`, "");
  if (board.characters.length) {
    lines.push("## Characters", "");
    for (const c of board.characters) lines.push(`- **${c.name}** — ${c.appearance}`);
    lines.push("");
  }
  let t = 0;
  board.scenes.forEach((s, i) => {
    lines.push(`## Scene ${i + 1}${s.title ? ` — ${s.title}` : ""}`, "", `*${formatDuration(t)} · ${s.durationSec}s*`, "");
    t += s.durationSec;
    const field = (label: string, v: string) => v.trim() && lines.push(`**${label}:** ${v.trim()}`, "");
    field("Narration", s.narration);
    field("Visual", s.visual);
    field("Image prompt", composeImagePrompt(s, board, project.exportSettings.aspect).replace(/\n/g, " · "));
    field("Animation", [s.animationStyle, s.animationPrompt].filter(Boolean).join(" — "));
    field("Camera", s.camera);
    field("Music", s.music);
    field("SFX", s.sfx);
    field("Characters", characterNames(board, s.characterIds));
    field("Notes", s.notes);
  });
  return lines.join("\n");
}

export function storyboardToJson(board: StoryboardDoc, project: Project): string {
  return JSON.stringify({ kind: "kiln-storyboard", version: 1, project: { id: project.id, name: project.name, aspect: project.exportSettings.aspect }, storyboard: board }, null, 2);
}
