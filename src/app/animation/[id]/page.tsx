import type { Metadata } from "next";
import { Suspense } from "react";
import { AnimationStudio } from "@/components/animation/AnimationStudio";
import { Page } from "@/components/ui";

export const metadata: Metadata = { title: "Animation" };

export default function AnimationPage({ params }: PageProps<"/animation/[id]">) {
  return (
    <Suspense fallback={<Page><div className="h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <AnimationStudio params={params} />
    </Suspense>
  );
}
