import type { Metadata } from "next";
import { ImageHome } from "@/components/images/ImageHome";

export const metadata: Metadata = { title: "Image Studio" };

export default function Page() {
  return <ImageHome />;
}
