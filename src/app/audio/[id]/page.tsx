import type { Metadata } from "next";
import { Suspense } from "react";
import { SoundStudio } from "@/components/audio/SoundStudio";
import { Page } from "@/components/ui";

export const metadata: Metadata = { title: "Music & Sound" };

export default function SoundPage({ params }: PageProps<"/audio/[id]">) {
  return (
    <Suspense fallback={<Page><div className="h-64 animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <SoundStudio params={params} />
    </Suspense>
  );
}
