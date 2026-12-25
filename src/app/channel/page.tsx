import type { Metadata } from "next";
import { ChannelHome } from "@/components/channel/ChannelHome";

export const metadata: Metadata = { title: "Channel Manager" };

export default function Page() {
  return <ChannelHome />;
}
