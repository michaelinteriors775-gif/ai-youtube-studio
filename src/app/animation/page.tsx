import type { Metadata } from "next";
import { AnimationHome } from "@/components/animation/AnimationHome";

export const metadata: Metadata = { title: "Animation Studio" };

export default function Page() {
  return <AnimationHome />;
}
