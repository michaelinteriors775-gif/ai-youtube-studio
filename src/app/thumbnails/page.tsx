import type { Metadata } from "next";
import { ThumbnailHome } from "@/components/thumbnails/ThumbnailHome";

export const metadata: Metadata = { title: "Thumbnail Studio" };

export default function Page() {
  return <ThumbnailHome />;
}
