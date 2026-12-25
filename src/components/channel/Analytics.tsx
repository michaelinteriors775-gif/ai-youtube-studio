"use client";

import { AlertTriangle, Table2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Panel, PanelHeader, Select, Spinner } from "@/components/ui";
import { cx, formatDuration } from "@/lib/format";
import { yt } from "@/lib/youtube/client";
import type { AnalyticsReport } from "@/lib/youtube/protocol";

type Metric = "views" | "minutes" | "subscribers";
const METRICS: { id: Metric; label: string }[] = [
  { id: "views", label: "Views" },
  { id: "minutes", label: "Watch time (minutes)" },
  { id: "subscribers", label: "Subscribers gained" },
];
const nf = new Intl.NumberFormat();
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

/** Channel analytics, or one video's when `videoId` is given. */
export function AnalyticsPanel({ videoId, compact = false }: { videoId?: string | null; compact?: boolean }) {
  const [days, setDays] = useState(28);
  const [result, setResult] = useState<{ key: string; report: AnalyticsReport | null; error: string | null } | null>(null);
  const key = `${days}:${videoId ?? ""}`;

  useEffect(() => {
    let cancelled = false;
    yt.analytics(days, videoId)
      .then((report) => !cancelled && setResult({ key, report, error: null }))
      .catch((e) => !cancelled && setResult({ key, report: null, error: e instanceof Error ? e.message : "Couldn't load analytics." }));
    return () => {
      cancelled = true;
    };
  }, [days, videoId, key]);

  const current = result?.key === key ? result : null;
  const r = current?.report ?? null;

  return (
    <Panel>
      <PanelHeader
        title={videoId ? "This video's performance" : "Channel performance"}
        description="From YouTube Analytics. Figures usually arrive two to three days late, so the last days look low."
        actions={
          <Select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-8 w-auto text-[12.5px]">
            <option value={7}>Last 7 days</option>
            <option value={28}>Last 28 days</option>
            <option value={90}>Last 90 days</option>
            <option value={365}>Last 365 days</option>
          </Select>
        }
      />
      <div className="p-5">
        {!current ? (
          <div className="flex h-40 items-center justify-center gap-2 text-[13px] text-ink-400">
            <Spinner /> Loading analytics…
          </div>
        ) : current.error ? (
          <p role="alert" className="flex gap-2 text-[13px] text-amber-400">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {current.error}
          </p>
        ) : r ? (
          <Report report={r} compact={compact} channel={!videoId} />
        ) : null}
      </div>
    </Panel>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-ink-800 bg-ink-850 px-4 py-3">
      <p className="text-[11.5px] uppercase tracking-wide text-ink-500">{label}</p>
      <p className="mt-1 font-mono text-[20px] text-ink-50">{value}</p>
      {note && <p className="text-[11.5px] text-ink-500">{note}</p>}
    </div>
  );
}

function Report({ report: r, compact, channel }: { report: AnalyticsReport; compact: boolean; channel: boolean }) {
  const [metric, setMetric] = useState<Metric>("views");
  const [table, setTable] = useState(false);
  const t = r.totals;
  const net = t.subscribersGained - t.subscribersLost;
  const empty = r.daily.every((d) => d.views === 0 && d.minutes === 0 && d.subscribers === 0);
  return (
    <div className="space-y-5">
      <div className={cx("grid gap-3", compact ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6")}>
        <Tile label="Views" value={nf.format(t.views)} />
        <Tile label="Watch time" value={`${nf.format(Math.round(t.minutes / 60))} h`} note={`${nf.format(t.minutes)} min`} />
        <Tile label="Avg. view" value={formatDuration(t.avgDuration)} />
        <Tile label="Subscribers" value={`${net >= 0 ? "+" : "−"}${nf.format(Math.abs(net))}`} note={`${nf.format(t.subscribersGained)} gained · ${nf.format(t.subscribersLost)} lost`} />
        {!compact && <Tile label="Likes" value={nf.format(t.likes)} />}
        {!compact && <Tile label="Comments" value={nf.format(t.comments)} />}
      </div>
      {empty ? (
        <p className="rounded-xl border border-dashed border-ink-700 p-6 text-center text-[13px] text-ink-400">No activity in this period yet.</p>
      ) : (
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div role="radiogroup" aria-label="Metric" className="flex flex-wrap gap-1">
              {METRICS.map((m) => (
                <button key={m.id} role="radio" aria-checked={metric === m.id} onClick={() => setMetric(m.id)} className={cx("rounded-lg px-2.5 py-1 text-[12.5px] transition-colors", metric === m.id ? "bg-ink-800 text-ink-50" : "text-ink-400 hover:text-ink-200")}>
                  {m.label}
                </button>
              ))}
            </div>
            <Button size="sm" variant="ghost" icon={<Table2 className="size-3.5" />} aria-pressed={table} onClick={() => setTable(!table)}>
              {table ? "Show chart" : "Show table"}
            </Button>
          </div>
          {table ? <DailyTable report={r} /> : <DailyBars data={r.daily} metric={metric} label={METRICS.find((m) => m.id === metric)!.label} />}
        </div>
      )}
      {channel && r.top.length > 0 && (
        <div>
          <h3 className="mb-2 text-[13px] font-medium text-ink-200">Top videos in this period</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="text-ink-500">
                <tr>
                  <th className="py-1.5 pr-3 font-normal">Video</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Views</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Watch time</th>
                  <th className="py-1.5 text-right font-normal">Avg. view</th>
                </tr>
              </thead>
              <tbody>
                {r.top.map((v) => (
                  <tr key={v.id} className="border-t border-ink-800">
                    <td className="max-w-[320px] truncate py-2 pr-3 text-ink-100">
                      <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`} target="_blank" rel="noreferrer" className="hover:text-ember-400">
                        {v.title}
                      </a>
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-ink-200">{nf.format(v.views)}</td>
                    <td className="py-2 pr-3 text-right font-mono text-ink-200">{nf.format(Math.round(v.minutes / 60))} h</td>
                    <td className="py-2 text-right font-mono text-ink-200">{formatDuration(v.avgDuration)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function DailyTable({ report }: { report: AnalyticsReport }) {
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-left text-[12.5px]">
        <thead className="sticky top-0 bg-ink-900 text-ink-500">
          <tr>
            <th className="py-1.5 pr-3 font-normal">Day</th>
            <th className="py-1.5 pr-3 text-right font-normal">Views</th>
            <th className="py-1.5 pr-3 text-right font-normal">Minutes watched</th>
            <th className="py-1.5 text-right font-normal">Subscribers gained</th>
          </tr>
        </thead>
        <tbody>
          {report.daily.map((d) => (
            <tr key={d.date} className="border-t border-ink-800 font-mono text-ink-200">
              <td className="py-1.5 pr-3 font-sans text-ink-300">{dayLabel(d.date)}</td>
              <td className="py-1.5 pr-3 text-right">{nf.format(d.views)}</td>
              <td className="py-1.5 pr-3 text-right">{nf.format(d.minutes)}</td>
              <td className="py-1.5 text-right">{nf.format(d.subscribers)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const W = 800;
const H = 220;
const PAD = { l: 44, r: 8, t: 10, b: 26 };

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= v)!;
}

/** One series of daily bars: one axis, recessive grid, a hover tooltip per day. */
function DailyBars({ data, metric, label }: { data: AnalyticsReport["daily"]; metric: Metric; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const values = useMemo(() => data.map((d) => d[metric]), [data, metric]);
  const max = niceMax(Math.max(...values));
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const step = iw / Math.max(1, data.length);
  const bw = Math.max(1, Math.min(28, step - 2));
  const y = (v: number) => PAD.t + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];
  const labelEvery = Math.ceil(data.length / 7);
  const h = hover !== null ? data[hover] : null;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${label} per day`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--color-ink-800)" strokeWidth={1} />
            <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--color-ink-500)">
              {nf.format(Math.round(t))}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const v = values[i];
          const x = PAD.l + i * step + (step - bw) / 2;
          const top = y(v);
          const bh = PAD.t + ih - top;
          const r = Math.min(4, bw / 2, bh);
          return (
            <g key={d.date}>
              {v > 0 && (
                <path
                  d={`M${x},${PAD.t + ih} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${PAD.t + ih} Z`}
                  fill={hover === null || hover === i ? "var(--color-ember-400)" : "var(--color-ember-600)"}
                />
              )}
              {i % labelEvery === 0 && (
                <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--color-ink-500)">
                  {dayLabel(d.date)}
                </text>
              )}
              {/* Hit target covers the whole column, not just the bar. */}
              <rect x={PAD.l + i * step} y={PAD.t} width={step} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {h && hover !== null && (
        <div className="pointer-events-none absolute top-1 rounded-lg border border-ink-700 bg-ink-950 px-2.5 py-1.5 text-[12px] shadow-lg" style={{ left: `${((PAD.l + (hover + 0.5) * step) / W) * 100}%`, transform: `translateX(${hover > data.length / 2 ? "-105%" : "5%"})` }}>
          <p className="text-ink-400">{dayLabel(h.date)}</p>
          <p className="font-mono text-ink-50">
            {nf.format(h[metric])} <span className="font-sans text-ink-400">{label.toLowerCase()}</span>
          </p>
        </div>
      )}
    </div>
  );
}
