import type { Metadata } from "next";
import { Suspense } from "react";
import { StoryboardStudio } from "@/components/storyboard/StoryboardStudio";
import { Page } from "@/components/ui";

export const metadata: Metadata = { title: "Storyboard" };

export default function StoryboardPage({ params }: PageProps<"/storyboard/[id]">) {
  return (
    <Suspense fallback={<Page><div className="h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <StoryboardStudio params={params} />
    </Suspense>
  );
}
