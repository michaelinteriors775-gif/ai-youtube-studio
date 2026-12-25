import type { Metadata } from "next";
import { Suspense } from "react";
import { ThumbnailEditor } from "@/components/thumbnails/ThumbnailStudio";
import { Page } from "@/components/ui";

export const metadata: Metadata = { title: "Thumbnail" };

export default function ThumbnailPage({ params }: PageProps<"/thumbnails/[id]">) {
  return (
    <Suspense fallback={<Page><div className="aspect-video max-h-[60vh] animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <ThumbnailEditor params={params} />
    </Suspense>
  );
}
