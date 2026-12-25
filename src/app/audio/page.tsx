import type { Metadata } from "next";
import { AudioHome } from "@/components/audio/AudioHome";

export const metadata: Metadata = { title: "Music & Sound" };

export default function Page() {
  return <AudioHome />;
}
