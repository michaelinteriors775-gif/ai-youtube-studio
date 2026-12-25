import type { Metadata } from "next";
import { ProjectPicker } from "@/components/projects/ProjectPicker";

export const metadata: Metadata = { title: "Script Studio" };

export default function Page() {
  return <ProjectPicker module="script" />;
}
