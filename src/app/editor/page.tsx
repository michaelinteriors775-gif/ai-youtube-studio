import type { Metadata } from "next";
import { EditorHome } from "@/components/editor/EditorHome";

export const metadata: Metadata = { title: "Video Editor" };

export default function Page() {
  return <EditorHome />;
}
