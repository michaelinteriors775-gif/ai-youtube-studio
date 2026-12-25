import { ExternalLink } from "lucide-react";
import { Panel, PanelHeader } from "@/components/ui";

/** Things YouTube only offers in YouTube Studio, so creators aren't left looking for them here. */
const ITEMS = [
  ["End screens and cards", "Not available through the YouTube API."],
  ["Monetisation and ad settings", "Managed in YouTube Studio → Earn; the API can't change them."],
  ["Copyright and content ID claims", "Checks run after upload; review them in YouTube Studio."],
  ["Comments moderation and community posts", "Not built into the studio."],
  ["Paid promotion and age restriction", "Set per video in YouTube Studio."],
  ["Shorts remixing, related video and Premieres", "Only in YouTube Studio or the YouTube app."],
  ["Deleting videos", "The studio never deletes videos; do it in YouTube Studio if you need to."],
] as const;

export function StudioOnly() {
  return (
    <Panel>
      <PanelHeader title="Done in YouTube Studio" description={<>These stay in YouTube Studio: most aren&rsquo;t offered by the YouTube API, and the rest aren&rsquo;t built into this studio.</>} />
      <ul className="grid gap-x-6 gap-y-2 p-5 text-[12.5px] sm:grid-cols-2">
        {ITEMS.map(([t, d]) => (
          <li key={t}>
            <span className="text-ink-200">{t}.</span> <span className="text-ink-400">{d}</span>
          </li>
        ))}
      </ul>
      <div className="border-t border-ink-800 px-5 py-3">
        <a href="https://studio.youtube.com/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12.5px] text-ember-400 hover:underline">
          Open YouTube Studio <ExternalLink className="size-3" />
        </a>
      </div>
    </Panel>
  );
}
