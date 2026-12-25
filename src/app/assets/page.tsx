import type { Metadata } from "next";
import { AssetBrowser } from "@/components/assets/AssetBrowser";
import { Page, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Asset Library" };

export default function AssetsPage() {
  return (
    <Page>
      <PageHeader
        eyebrow="Workspace"
        title="Asset Library"
        description="Every imported and generated file. Media is analysed and stored locally in your browser — no upload, no storage bill."
      />
      <AssetBrowser />
    </Page>
  );
}
