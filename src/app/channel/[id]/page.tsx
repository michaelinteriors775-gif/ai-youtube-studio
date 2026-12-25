import type { Metadata } from "next";
import { Suspense } from "react";
import { PublishEditor } from "@/components/channel/PublishStudio";
import { Page } from "@/components/ui";

export const metadata: Metadata = { title: "Publish to YouTube" };

export default function PublishPage({ params }: PageProps<"/channel/[id]">) {
  return (
    <Suspense fallback={<Page><div className="h-64 animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <PublishEditor params={params} />
    </Suspense>
  );
}
