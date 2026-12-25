"use client";

import type { Asset, Project } from "@/lib/types";

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFilename(name: string): string {
  return name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "untitled";
}

/**
 * Project export: the project document plus metadata of its linked assets.
 * Media files themselves are not embedded (they can be gigabytes); download them from the Asset Library.
 */
export function exportProjectJson(project: Project, assets: Asset[]) {
  const payload = {
    kind: "kiln-studio/project",
    exportedAt: new Date().toISOString(),
    project,
    assets: assets
      .filter((a) => a.projectId === project.id)
      .map(({ poster: _poster, waveform: _waveform, ...meta }) => meta),
  };
  downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), `${safeFilename(project.name)}.kiln.json`);
}
