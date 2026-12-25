"use client";

import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { VideoStatus } from "./shared";

export function AnimationHome() {
  return <ProjectPicker module="animation" actions={<VideoStatus />} />;
}
