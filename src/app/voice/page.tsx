import type { Metadata } from "next";
import { VoiceHome } from "@/components/voice/VoiceHome";

export const metadata: Metadata = { title: "Voice Studio" };

export default function Page() {
  return <VoiceHome />;
}
