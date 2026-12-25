import type { Metadata } from "next";
import { Suspense } from "react";
import { ScriptStudio } from "@/components/script/ScriptStudio";
import { Page } from "@/components/ui";

export const metadata: Metadata = { title: "Script Studio" };

export default function ScriptPage({ params }: PageProps<"/script/[id]">) {
  return (
    <Suspense fallback={<Page><div className="h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <ScriptStudio params={params} />
    </Suspense>
  );
}
