import type { Metadata } from "next";
import { ProjectPicker } from "@/components/projects/ProjectPicker";

export const metadata: Metadata = { title: "Storyboard" };

export default function Page() {
  return <ProjectPicker module="storyboard" />;
}
