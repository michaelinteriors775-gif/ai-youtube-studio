import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { NarrationStudio } from "@/components/voice/NarrationStudio";

export const metadata: Metadata = { title: "Narration" };

export default function NarrationPage({ params }: PageProps<"/voice/[id]">) {
  return (
    <Suspense fallback={<Page><div className="h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <NarrationStudio params={params} />
    </Suspense>
  );
}
