import type { Metadata } from "next";
import { Suspense } from "react";
import { SeoEditor } from "@/components/seo/SeoStudio";
import { Page } from "@/components/ui";

export const metadata: Metadata = { title: "YouTube SEO" };

export default function SeoPage({ params }: PageProps<"/seo/[id]">) {
  return (
    <Suspense fallback={<Page><div className="h-64 animate-pulse rounded-[var(--radius-panel)] bg-ink-900" /></Page>}>
      <SeoEditor params={params} />
    </Suspense>
  );
}
