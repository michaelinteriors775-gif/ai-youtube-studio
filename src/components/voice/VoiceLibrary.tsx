"use client";

import { Pause, Play, Plus, RotateCcw, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge, Button, Input, Panel, PanelHeader, Select, Spinner } from "@/components/ui";
import { fetchVoices } from "@/lib/voice/client";
import type { VoiceListResponse, VoiceSummary } from "@/lib/voice/protocol";
import { useAudioPlayer } from "./playback";
import { voiceMeta, type ProfileDraftSource } from "./ProfileEditor";

interface Result {
  query: string;
  data: VoiceListResponse | null;
  error: string | null;
}

const uniq = (list: string[]) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b));

/** Browse the ElevenLabs voices available to the configured account. */
export function VoiceLibrary({ onUse }: { onUse: (source: ProfileDraftSource) => void }) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [more, setMore] = useState<{ loading: boolean; error: string | null }>({ loading: false, error: null });
  const [filters, setFilters] = useState({ gender: "", accent: "", language: "", useCase: "" });
  const player = useAudioPlayer();

  // Debounce typing into a server-side search.
  useEffect(() => {
    const t = setTimeout(() => setQuery(input.trim()), 400);
    return () => clearTimeout(t);
  }, [input]);

  const key = `${query}#${attempt}`;
  useEffect(() => {
    const ac = new AbortController();
    fetchVoices({ search: query }, ac.signal).then(
      (data) => setResult({ query: key, data, error: null }),
      (e) => {
        if (!ac.signal.aborted) setResult({ query: key, data: null, error: e instanceof Error ? e.message : "Could not load voices." });
      },
    );
    return () => ac.abort();
  }, [query, key]);

  const loading = !result || result.query !== key;
  const voices = useMemo(() => (loading ? [] : (result?.data?.voices ?? [])), [loading, result]);
  const options = useMemo(
    () => ({
      gender: uniq(voices.map((v) => v.gender)),
      accent: uniq(voices.map((v) => v.accent)),
      language: uniq(voices.flatMap((v) => [v.language, ...v.languages])),
      useCase: uniq(voices.map((v) => v.useCase)),
    }),
    [voices],
  );
  const shown = voices.filter(
    (v) =>
      (!filters.gender || v.gender === filters.gender) &&
      (!filters.accent || v.accent === filters.accent) &&
      (!filters.language || v.language === filters.language || v.languages.includes(filters.language)) &&
      (!filters.useCase || v.useCase === filters.useCase),
  );

  const loadMore = async () => {
    const token = result?.data?.nextPageToken;
    if (!token || !result?.data) return;
    setMore({ loading: true, error: null });
    try {
      const next = await fetchVoices({ search: query, pageToken: token });
      setResult((r) => (r && r.data ? { ...r, data: { ...next, voices: [...r.data.voices, ...next.voices.filter((v) => !r.data!.voices.some((x) => x.id === v.id))] } } : r));
      setMore({ loading: false, error: null });
    } catch (e) {
      setMore({ loading: false, error: e instanceof Error ? e.message : "Could not load more voices." });
    }
  };

  const filterSelect = (k: keyof typeof filters, label: string) =>
    options[k].length > 0 && (
      <Select aria-label={label} value={filters[k]} onChange={(e) => setFilters((f) => ({ ...f, [k]: e.target.value }))} className="h-9 w-auto min-w-0 max-w-44 text-[12.5px]">
        <option value="">{label}: any</option>
        {options[k].map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </Select>
    );

  return (
    <Panel>
      <PanelHeader title="ElevenLabs voice library" description={result?.data ? `${result.data.total.toLocaleString()} voices available to your account` : "Voices available to your ElevenLabs account"} />
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-5 pb-4">
        <div className="relative min-w-[min(100%,16rem)] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-500" />
          <Input aria-label="Search voices" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Search name, accent, style…" className="h-9 pl-8" />
        </div>
        {filterSelect("gender", "Gender")}
        {filterSelect("accent", "Accent")}
        {filterSelect("language", "Language")}
        {filterSelect("useCase", "Use")}
      </div>

      {loading ? (
        <div className="flex h-40 items-center justify-center gap-2 text-[13px] text-ink-400">
          <Spinner /> Loading voices…
        </div>
      ) : result?.error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 px-5 py-6 text-[13px] text-rose-400">
          {result.error}
          <Button size="sm" variant="secondary" icon={<RotateCcw className="size-3.5" />} onClick={() => setAttempt((a) => a + 1)}>
            Try again
          </Button>
        </div>
      ) : shown.length === 0 ? (
        <p className="px-5 py-8 text-center text-[13px] text-ink-400">{voices.length ? "No voices match these filters." : "No voices found."}</p>
      ) : (
        <ul className="grid gap-px bg-ink-800 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((v) => (
            <VoiceCard key={v.id} voice={v} playing={player.current === v.id} onPreview={() => void player.play(v.id, async () => v.previewUrl)} onUse={() => onUse({ voice: v })} />
          ))}
        </ul>
      )}
      {player.error && <p className="px-5 py-2 text-[12.5px] text-rose-400">{player.error}</p>}
      {!loading && result?.data?.nextPageToken && (
        <div className="flex items-center justify-center gap-3 border-t border-ink-800 p-3">
          <Button size="sm" variant="ghost" loading={more.loading} onClick={() => void loadMore()}>
            Load more voices
          </Button>
          {more.error && <span className="text-[12.5px] text-rose-400">{more.error}</span>}
        </div>
      )}
    </Panel>
  );
}

function VoiceCard({ voice, playing, onPreview, onUse }: { voice: VoiceSummary; playing: boolean; onPreview: () => void; onUse: () => void }) {
  const meta = voiceMeta(voice);
  return (
    <li className="flex flex-col gap-2 bg-ink-900 p-4">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onPreview}
          disabled={!voice.previewUrl}
          aria-label={playing ? `Pause ${voice.name} preview` : `Play ${voice.name} preview`}
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-ink-800 text-ink-100 transition-colors hover:bg-ember-500 hover:text-ink-950 disabled:opacity-40"
        >
          {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-medium text-ink-50">{voice.name}</p>
          <p className="truncate text-[12px] capitalize text-ink-400">{meta || "No labels"}</p>
        </div>
        {voice.category && <Badge>{voice.category}</Badge>}
      </div>
      {voice.description && <p className="line-clamp-2 text-[12.5px] text-ink-300">{voice.description}</p>}
      {voice.languages.length > 1 && <p className="truncate text-[11.5px] text-ink-500">Verified: {voice.languages.join(", ")}</p>}
      <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={onUse} className="mt-auto self-start">
        Use this voice
      </Button>
    </li>
  );
}
