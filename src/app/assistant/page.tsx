import type { Metadata } from "next";
import { Suspense } from "react";
import { AssistantView } from "@/components/assistant/AssistantView";
import { Page } from "@/components/ui";

export const metadata: Metadata = { title: "AI Assistant" };

export default function Assistant() {
  return (
    <Suspense fallback={<Page><div className="h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <AssistantView />
    </Suspense>
  );
}
