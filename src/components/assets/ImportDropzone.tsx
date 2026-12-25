"use client";

import { forwardRef, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, UploadCloud, X } from "lucide-react";
import { Spinner } from "@/components/ui";
import { cx, formatBytes } from "@/lib/format";
import { ACCEPTED_TYPES } from "@/lib/media/probe";
import { useAssets } from "@/stores/assets";

export interface DropzoneHandle {
  open: () => void;
}

/**
 * Wraps content in a drop target. Files dropped (or picked) are analysed in the
 * browser and stored in IndexedDB — nothing is uploaded.
 */
export const ImportDropzone = forwardRef<DropzoneHandle, { projectId?: string | null; children: ReactNode; className?: string }>(function ImportDropzone(
  { projectId = null, children, className },
  ref,
) {
  const importFiles = useAssets((s) => s.importFiles);
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const depth = useRef(0);

  useImperativeHandle(ref, () => ({ open: () => inputRef.current?.click() }));

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  return (
    <div
      className={cx("relative", className)}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current++;
        setOver(true);
      }}
      onDragOver={(e) => hasFiles(e) && e.preventDefault()}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        void importFiles(Array.from(e.dataTransfer.files), projectId);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPTED_TYPES}
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          void importFiles(files, projectId);
        }}
      />
      {children}
      {over && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-[var(--radius-panel)] border-2 border-dashed border-ember-500 bg-ink-950/85">
          <div className="text-center">
            <UploadCloud className="mx-auto size-8 text-ember-400" />
            <p className="mt-2 text-[14px] font-semibold text-ink-50">Drop to import</p>
            <p className="text-[12px] text-ink-400">Video, audio and images stay in this browser</p>
          </div>
        </div>
      )}
    </div>
  );
});

export function ImportQueue() {
  const imports = useAssets((s) => s.imports);
  const clear = useAssets((s) => s.clearFinishedImports);
  if (!imports.length) return null;
  const active = imports.filter((j) => j.status !== "done" && j.status !== "error").length;
  return (
    <div className="mb-5 rounded-xl border border-ink-800 bg-ink-900">
      <div className="flex items-center justify-between border-b border-ink-800 px-4 py-2.5">
        <p className="text-[13px] font-medium text-ink-100">{active ? `Importing ${active} file${active > 1 ? "s" : ""}…` : "Import finished"}</p>
        {!active && (
          <button type="button" onClick={clear} className="inline-flex items-center gap-1 text-[12px] text-ink-400 hover:text-ink-100">
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>
      <ul className="max-h-48 divide-y divide-ink-800 overflow-y-auto">
        {imports.map((j) => (
          <li key={j.id} className="flex items-center gap-3 px-4 py-2 text-[13px]">
            {j.status === "done" ? <CheckCircle2 className="size-4 text-sage-400" /> : j.status === "error" ? <AlertCircle className="size-4 text-rose-400" /> : <Spinner className="size-3.5 text-ember-400" />}
            <span className="min-w-0 flex-1 truncate text-ink-200">{j.name}</span>
            <span className={cx("shrink-0 text-[12px]", j.status === "error" ? "text-rose-400" : "text-ink-400")}>
              {j.status === "error" ? j.error : j.status === "queued" ? "Waiting" : j.status === "analyzing" ? "Analysing media" : j.status === "saving" ? "Saving" : "Done"}
            </span>
            <span className="hidden w-16 shrink-0 text-right font-mono text-[11px] text-ink-500 sm:block">{formatBytes(j.size)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
