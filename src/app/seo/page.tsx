import type { Metadata } from "next";
import { SeoHome } from "@/components/seo/SeoHome";

export const metadata: Metadata = { title: "YouTube SEO" };

export default function Page() {
  return <SeoHome />;
}
