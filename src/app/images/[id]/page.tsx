import type { Metadata } from "next";
import { Suspense } from "react";
import { ImageStudio } from "@/components/images/ImageStudio";
import { Page } from "@/components/ui";

export const metadata: Metadata = { title: "Images" };

export default function ImagesPage({ params }: PageProps<"/images/[id]">) {
  return (
    <Suspense fallback={<Page><div className="h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <ImageStudio params={params} />
    </Suspense>
  );
}
