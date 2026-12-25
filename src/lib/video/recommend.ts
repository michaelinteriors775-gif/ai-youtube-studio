import type { Scene } from "@/lib/types";
import type { MotionMove } from "./motion";

export interface ClipSuggestion {
  kind: "motion" | "ai";
  /** Camera move for pan & zoom (also used as the fallback when AI is suggested but not set up). */
  move: MotionMove;
  /** Plain-language reason, quoting what in the scene led to it. */
  reason: string;
}

/** Words that describe things moving inside the frame, which a still-image camera move can't show. */
const SUBJECT_MOTION = /\b(walk|walks|walking|run|runs|running|fly|flies|flying|swim|swims|dance|dances|dancing|explod\w*|pour\w*|fall\w*|wave\w*|turn\w*|talk\w*|speak\w*|smil\w*|fight\w*|driv\w*|rid(e|es|ing)|burn\w*|flow\w*|crash\w*|jump\w*|climb\w*|grow\w*|transform\w*|morph\w*|spin\w*|blink\w*|gestur\w*|march\w*|collaps\w*|erupt\w*|splash\w*)\b/i;

const CAMERA: [RegExp, MotionMove][] = [
  [/\b(zoom(s|ing)? in|push(es|ing)? in|dolly in|close[- ]in)\b/i, "zoom-in"],
  [/\b(zoom(s|ing)? out|pull(s|ing)? (back|out)|dolly out|reveal\w*)\b/i, "zoom-out"],
  [/\bpan(s|ning)? left\b/i, "pan-left"],
  [/\b(pan(s|ning)? right|track(s|ing)?|truck(s|ing)?)\b/i, "pan-right"],
  [/\b(tilt(s|ing)? up|crane up|ris(e|es|ing))\b/i, "pan-up"],
  [/\b(tilt(s|ing)? down|crane down|descend\w*)\b/i, "pan-down"],
  [/\b(establishing|wide|aerial|landscape|drone)\b/i, "drift"],
];

/**
 * Suggests how to animate a scene, from its camera, animation and visual notes.
 * Rules only (no AI call), so it is instant, free and explainable.
 */
export function suggestClip(scene: Scene): ClipSuggestion {
  const camera = `${scene.camera} ${scene.animationStyle}`;
  const motionText = `${scene.animationPrompt} ${scene.animationStyle} ${scene.visual}`;
  const cam = CAMERA.find(([re]) => re.test(camera)) ?? CAMERA.find(([re]) => re.test(motionText));
  const move: MotionMove = cam?.[1] ?? "zoom-in";
  const subject = SUBJECT_MOTION.exec(motionText);
  if (subject) {
    return { kind: "ai", move, reason: `The scene describes something moving (“${subject[0]}”), which a camera move over a still image can't show.` };
  }
  const camWord = cam ? cam[0].exec(camera)?.[0] ?? cam[0].exec(motionText)?.[0] : null;
  return {
    kind: "motion",
    move,
    reason: camWord ? `The scene calls for a camera move (“${camWord}”) over a still shot: pan & zoom does that for free.` : "Nothing in the scene needs moving subjects, so a slow camera move over its image is enough, and free.",
  };
}

/** Closest allowed duration to the scene's length. */
export function nearestDuration(options: number[], seconds: number): number {
  return options.reduce((best, d) => (Math.abs(d - seconds) < Math.abs(best - seconds) ? d : best), options[0]);
}
