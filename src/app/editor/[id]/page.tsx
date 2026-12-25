import type { Metadata } from "next";
import { Suspense } from "react";
import { VideoEditor } from "@/components/editor/Editor";
import { Page } from "@/components/ui";

export const metadata: Metadata = { title: "Editor" };

export default function EditorPage({ params }: PageProps<"/editor/[id]">) {
  return (
    <Suspense fallback={<Page><div className="h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <VideoEditor params={params} />
    </Suspense>
  );
}
