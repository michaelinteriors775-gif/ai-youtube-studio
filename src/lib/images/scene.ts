import { composeImagePrompt, normalizeStoryboard } from "@/lib/docs";
import type { Project, Scene, StoryboardDoc } from "@/lib/types";

/** Prompt for a storyboard scene: its image prompt (or visual), its characters' looks and the board's style. */
export function scenePrompt(scene: Scene, board: Pick<StoryboardDoc, "characters" | "visualStyle">): string {
  const base = scene.imagePrompt.trim() ? scene : { ...scene, imagePrompt: scene.visual.trim() || scene.narration.trim() };
  // The aspect ratio is sent as a setting, so the composer's "Aspect ratio" line is dropped.
  return composeImagePrompt(base, board, "")
    .split("\n")
    .filter((l) => !/^Aspect ratio/.test(l))
    .join("\n")
    .trim();
}

/** Reference images of the characters in a scene, in scene order, at most `max`. */
export function sceneReferences(scene: Scene, board: Pick<StoryboardDoc, "characters">, max: number): string[] {
  if (max <= 0) return [];
  return board.characters
    .filter((c) => scene.characterIds.includes(c.id) && c.referenceAssetId)
    .map((c) => c.referenceAssetId!)
    .slice(0, max);
}

export function illustratedCount(project: Project): { illustrated: number; scenes: number } {
  const scenes = normalizeStoryboard(project.storyboard).scenes;
  return { illustrated: scenes.filter((s) => s.imageAssetId).length, scenes: scenes.length };
}
