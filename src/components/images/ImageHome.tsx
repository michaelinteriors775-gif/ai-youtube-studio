"use client";

import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { useImageProviders } from "@/lib/images/useImageProviders";
import { ImageSetupNotice, ImageStatus } from "./shared";

export function ImageHome() {
  const { configured, loading } = useImageProviders();
  return (
    <ProjectPicker module="images" actions={<ImageStatus />}>
      {!loading && !configured.length && <ImageSetupNotice className="mt-6" />}
    </ProjectPicker>
  );
}
