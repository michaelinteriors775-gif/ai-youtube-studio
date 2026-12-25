"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { ProjectFormDialog } from "@/components/projects/ProjectFormDialog";
import { statusTone } from "@/components/projects/shared";
import { Button, IconButton, Page, PageHeader, Panel, PanelHeader } from "@/components/ui";
import { cx, toIsoDate } from "@/lib/format";
import type { Project } from "@/lib/types";
import { useClientDate } from "@/lib/useClientDate";
import { useProjects } from "@/stores/projects";
import { toast } from "@/stores/toasts";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const chipTone: Record<string, string> = {
  neutral: "border-ink-600 bg-ink-800 text-ink-200",
  azure: "border-[#21354d] bg-azure-900 text-azure-400",
  amber: "border-[#4a3a17] bg-amber-900 text-amber-400",
  ember: "border-[#5a2c18] bg-ember-900 text-ember-300",
  sage: "border-[#25402c] bg-sage-900 text-sage-400",
};

function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // Monday-first
  const start = new Date(year, month, 1 - offset);
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

function Chip({ p }: { p: Project }) {
  return (
    <Link
      href={`/projects/${p.id}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/kiln-project", p.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      title={`${p.name} — drag to reschedule`}
      className={cx("block truncate rounded-md border px-1.5 py-0.5 text-[11.5px] font-medium", chipTone[statusTone[p.status]])}
    >
      {p.name}
    </Link>
  );
}

export function CalendarView() {
  const projects = useProjects((s) => s.projects);
  const update = useProjects((s) => s.update);
  const now = useClientDate();
  const today = now ? toIsoDate(now) : "";
  // `picked` is the month the user navigated to; null means "current month".
  const [picked, setPicked] = useState<{ y: number; m: number } | null>(null);
  const cursor = picked ?? (now ? { y: now.getFullYear(), m: now.getMonth() } : null);
  const [newOn, setNewOn] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const cy = cursor?.y;
  const cm = cursor?.m;
  const days = useMemo(() => (cy == null || cm == null ? [] : monthGrid(cy, cm)), [cy, cm]);
  const byDate = useMemo(() => {
    const map = new Map<string, Project[]>();
    for (const p of projects) if (p.targetDate) map.set(p.targetDate, [...(map.get(p.targetDate) ?? []), p]);
    return map;
  }, [projects]);
  const unscheduled = projects.filter((p) => !p.targetDate && p.status !== "published");
  const monthLabel = cursor ? new Date(cursor.y, cursor.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : "\u00a0";
  const shift = (n: number) => {
    if (!cursor) return;
    const d = new Date(cursor.y, cursor.m + n, 1);
    setPicked({ y: d.getFullYear(), m: d.getMonth() });
  };

  async function drop(e: React.DragEvent, iso: string | null) {
    const id = e.dataTransfer.getData("text/kiln-project");
    setDropTarget(null);
    if (!id) return;
    e.preventDefault();
    const p = projects.find((x) => x.id === id);
    if (!p || p.targetDate === iso) return;
    await update(id, { targetDate: iso });
    toast({ tone: "success", title: iso ? "Rescheduled" : "Unscheduled", description: p.name });
  }

  const dragProps = (iso: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (Array.from(e.dataTransfer.types).includes("text/kiln-project")) {
        e.preventDefault();
        setDropTarget(iso ?? "none");
      }
    },
    onDragLeave: () => setDropTarget(null),
    onDrop: (e: React.DragEvent) => void drop(e, iso),
  });

  return (
    <Page>
      <PageHeader
        eyebrow="Workspace"
        title="Content Calendar"
        description="Projects placed by target publish date. Drag a project to reschedule it; click an empty day to plan a new video."
        actions={
          <div className="flex items-center gap-1">
            <IconButton label="Previous month" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></IconButton>
            <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>Today</Button>
            <IconButton label="Next month" onClick={() => shift(1)}><ChevronRight className="size-4" /></IconButton>
          </div>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-800 px-5 py-3.5">
            <h2 className="text-[17px] font-semibold text-ink-50" aria-live="polite">{monthLabel}</h2>
          </div>
          <div className="overflow-x-auto">
            <div className="min-w-[700px]">
              <div className="grid grid-cols-7 border-b border-ink-800">
                {WEEKDAYS.map((d) => <div key={d} className="px-2 py-2 font-mono text-[10.5px] uppercase tracking-wider text-ink-500">{d}</div>)}
              </div>
              <div className="grid grid-cols-7">
                {days.map((d) => {
                  const iso = toIsoDate(d);
                  const inMonth = d.getMonth() === cm;
                  const items = byDate.get(iso) ?? [];
                  return (
                    <div
                      key={iso}
                      {...dragProps(iso)}
                      className={cx(
                        "group relative min-h-[104px] border-b border-r border-ink-800 p-1.5 [&:nth-child(7n)]:border-r-0",
                        !inMonth && "bg-ink-950/50",
                        dropTarget === iso && "bg-ember-900/40",
                      )}
                    >
                      <div className="mb-1 flex items-center justify-between">
                        <span className={cx("flex size-6 items-center justify-center rounded-md font-mono text-[11px]", iso === today ? "bg-ember-500 font-semibold text-ink-950" : inMonth ? "text-ink-300" : "text-ink-600")}>
                          {d.getDate()}
                        </span>
                        <button type="button" aria-label={`Plan a video on ${d.toDateString()}`} onClick={() => setNewOn(iso)} className="flex size-5 items-center justify-center rounded text-ink-500 opacity-0 hover:bg-ink-800 hover:text-ink-100 focus:opacity-100 group-hover:opacity-100">
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                      <div className="space-y-1">{items.map((p) => <Chip key={p.id} p={p} />)}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </Panel>

        <Panel className={cx("h-fit", dropTarget === "none" && "border-ember-500")}>
          <div {...dragProps(null)}>
            <PanelHeader title="Unscheduled" description="Drag onto a day to schedule. Drop here to clear a date." />
            <div className="space-y-1.5 p-4">
              {unscheduled.length === 0 ? <p className="text-[13px] text-ink-400">Every active project has a date.</p> : unscheduled.map((p) => <Chip key={p.id} p={p} />)}
            </div>
          </div>
        </Panel>
      </div>

      {newOn && <ProjectFormDialog key={newOn} open onClose={() => setNewOn(null)} initialDate={newOn} />}
    </Page>
  );
}
