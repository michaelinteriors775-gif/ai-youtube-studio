/**
 * Builds the plain-text context the assistant receives. The same string is
 * shown to the user under "What the assistant can see", so nothing is sent
 * that the user cannot inspect.
 */

import { normalizeScript, normalizeStoryboard, spokenWordCount } from "@/lib/docs";
import { normalizeTimeline, timelineDuration } from "@/lib/editor/model";
import { formatDuration, toIsoDate } from "@/lib/format";
import { PROJECT_STATUSES, VIDEO_FORMATS, type Asset, type Project } from "@/lib/types";

const SCRIPT_LIMIT = 15000;

export function buildAssistantContext(project: Project | null, all: Project[], assets: Asset[], today: Date): string {
  const lines: string[] = [`Today: ${toIsoDate(today)}`];

  if (project) {
    const script = normalizeScript(project.script, project);
    const board = normalizeStoryboard(project.storyboard);
    const words = spokenWordCount(script.text);
    const mine = assets.filter((a) => a.projectId === project.id);
    const count = (k: Asset["kind"]) => mine.filter((a) => a.kind === k).length;

    lines.push(
      "",
      "## Open project",
      `Name: ${project.name}`,
      `Format: ${VIDEO_FORMATS.find((f) => f.id === project.format)?.label ?? project.format} (${project.exportSettings.aspect})`,
      `Status: ${PROJECT_STATUSES.find((s) => s.id === project.status)?.label ?? project.status}`,
      `Target publish date: ${project.targetDate ?? "not set"}`,
      `Niche: ${project.niche || "not set"}`,
      `Description: ${project.description || "none"}`,
    );
    if (project.notes.trim()) lines.push(`Notes:\n${project.notes.slice(0, 3000)}`);
    lines.push(`Media in project: ${count("video")} video, ${count("image")} image, ${count("audio")} audio`);

    lines.push("", "## Script");
    if (!script.text.trim()) {
      lines.push("No script yet.", `Topic: ${script.topic || "not set"}`);
    } else {
      lines.push(
        `Topic: ${script.topic}`,
        `Settings: ${script.settings.durationMin} min target, tone ${script.settings.tone}, audience ${script.settings.audience || "unspecified"}, ${script.settings.language}`,
        `Length: ${words} spoken words, about ${formatDuration(Math.round((words / script.settings.wordsPerMinute) * 60))} at ${script.settings.wordsPerMinute} wpm`,
      );
      if (script.packaging.title) lines.push(`Chosen title: ${script.packaging.title}`);
      const cut = script.text.length > SCRIPT_LIMIT;
      lines.push(`Text${cut ? ` (first ${SCRIPT_LIMIT.toLocaleString()} of ${script.text.length.toLocaleString()} characters)` : ""}:`, '"""', script.text.slice(0, SCRIPT_LIMIT), '"""');
    }

    const narration = project.narration;
    if (narration?.segments.length) {
      const voiced = narration.segments.filter((s) => s.take).length;
      const secs = narration.segments.reduce((a, s) => a + (s.take?.duration ?? 0), 0);
      lines.push("", "## Narration", `${voiced} of ${narration.segments.length} sentences voiced (from the ${narration.source}), about ${formatDuration(Math.round(secs))} of audio.`);
    }

    lines.push("", "## Storyboard");
    if (!board.scenes.length) {
      lines.push("No scenes yet.");
    } else {
      const total = board.scenes.reduce((a, s) => a + s.durationSec, 0);
      lines.push(`${board.scenes.length} scenes, ${formatDuration(total)} total. Visual style: ${board.visualStyle || "not set"}`);
      const illustrated = board.scenes.filter((s) => s.imageAssetId).length;
      lines.push(`Images: ${illustrated} of ${board.scenes.length} scenes have a chosen image (made in Image Studio).`);
      const animated = board.scenes.filter((s) => s.videoAssetId).length;
      lines.push(`Clips: ${animated} of ${board.scenes.length} scenes have a chosen video clip (made in Animation Studio).`);
      board.scenes.slice(0, 60).forEach((s, i) => lines.push(`${i + 1}. ${s.title || "Untitled"} (${s.durationSec}s): ${s.visual || s.narration.slice(0, 140)}`));
      if (board.characters.length) lines.push(`Characters: ${board.characters.map((c) => `${c.name} — ${c.appearance}`).join("; ")}`);
    }
    const timeline = normalizeTimeline(project.timeline);
    lines.push("", "## Edit");
    lines.push(timeline?.clips.length ? `Video Editor timeline: ${timeline.clips.length} clips on ${timeline.tracks.length} tracks, ${formatDuration(timelineDuration(timeline))} long. The assistant cannot edit the timeline; the user edits and exports it in the Video Editor.` : "The Video Editor timeline is not started.");
    lines.push("", "## Publish");
    lines.push(project.thumbnailAssetId ? "Thumbnail: exported and chosen in Thumbnail Studio." : project.thumbnail ? "Thumbnail: a design is in progress in Thumbnail Studio, not exported yet." : "Thumbnail: not started.");
    if (project.seo) {
      lines.push(`SEO title: ${project.seo.title || "(none)"}`);
      if (project.seo.keyword) lines.push(`Search phrase: ${project.seo.keyword}`);
      lines.push(`Tags: ${project.seo.tags.length}; hashtags: ${project.seo.hashtags.join(" ") || "none"}`);
    } else lines.push("SEO: not started.");
    const y = project.youtube;
    const ys = y?.settings;
    lines.push(y?.videoId ? `YouTube: uploaded (${ys?.scheduleAt ? `scheduled for ${ys.scheduleAt}` : ys?.privacy}).` : y?.pending ? "YouTube: an upload was started and is paused." : "YouTube: not uploaded.");
    lines.push("The assistant cannot change thumbnails, music and sound, SEO fields or YouTube uploads directly; the user does that in Thumbnail Studio, Music & Sound, YouTube SEO and Channel Manager. It can't see channel statistics.");
  } else {
    lines.push("", "No project is open. Only create_project actions are possible.");
  }

  const others = all.filter((p) => p.id !== project?.id).slice(0, 25);
  if (others.length) {
    lines.push("", "## Other projects");
    for (const p of others) lines.push(`- ${p.name} · ${PROJECT_STATUSES.find((s) => s.id === p.status)?.label} · target ${p.targetDate ?? "none"}`);
  }
  return lines.join("\n");
}
