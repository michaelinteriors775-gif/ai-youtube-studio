"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, FolderOpen, Plus, Search, Upload } from "lucide-react";
import { MODULES } from "@/config/modules";
import { cx } from "@/lib/format";
import { useProjects } from "@/stores/projects";
import { useUI } from "@/stores/ui";

interface Item {
  id: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

export function CommandPalette() {
  const open = useUI((s) => s.paletteOpen);
  const setOpen = useUI((s) => s.setPaletteOpen);
  const setNewProjectOpen = useUI((s) => s.setNewProjectOpen);
  const projects = useProjects((s) => s.projects);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Global shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!useUI.getState().paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      setQuery("");
      setIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
    if (!open && d.open) d.close();
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const go = (href: string) => () => { setOpen(false); router.push(href); };
    const actions: Item[] = [
      { id: "a-new", label: "Create new project", hint: "Action", icon: Plus, run: () => { setOpen(false); setNewProjectOpen(true); } },
      { id: "a-import", label: "Import media", hint: "Action", icon: Upload, run: () => { setOpen(false); useUI.getState().setImportRequested(true); router.push("/assets"); } },
    ];
    const mods: Item[] = MODULES.map((m) => ({ id: `m-${m.id}`, label: m.label, hint: "Go to", icon: m.icon, run: go(m.href) }));
    const projs: Item[] = projects.slice(0, 30).map((p) => ({ id: `p-${p.id}`, label: p.name, hint: "Project", icon: FolderOpen, run: go(`/projects/${p.id}`) }));
    const all = [...actions, ...mods, ...projs];
    const q = query.trim().toLowerCase();
    return q ? all.filter((i) => i.label.toLowerCase().includes(q)) : all;
  }, [projects, query, router, setOpen, setNewProjectOpen]);

  const safeIndex = Math.min(index, Math.max(0, items.length - 1));

  return (
    <dialog
      ref={dialogRef}
      aria-label="Command palette"
      onClose={() => setOpen(false)}
      onClick={(e) => e.target === dialogRef.current && setOpen(false)}
      className="mx-auto mt-[12vh] w-[calc(100%-2rem)] max-w-xl rounded-2xl border border-ink-700 bg-ink-900 p-0 text-ink-100 shadow-2xl"
    >
      <div className="flex items-center gap-3 border-b border-ink-800 px-4">
        <Search className="size-4 text-ink-400" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(items.length - 1, i + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
            if (e.key === "Enter") { e.preventDefault(); items[safeIndex]?.run(); }
          }}
          placeholder="Search modules, projects and actions"
          aria-label="Search"
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={items[safeIndex] ? `pi-${items[safeIndex].id}` : undefined}
          className="h-12 flex-1 bg-transparent text-[14px] text-ink-50 placeholder:text-ink-500 focus:outline-none"
        />
      </div>
      <ul id="palette-list" role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
        {items.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-ink-400">No matches</li>}
        {items.map((item, i) => (
          <li
            key={item.id}
            id={`pi-${item.id}`}
            role="option"
            aria-selected={i === safeIndex}
            onMouseMove={() => setIndex(i)}
            onClick={item.run}
            className={cx("flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-[13px]", i === safeIndex ? "bg-ink-800 text-ink-50" : "text-ink-300")}
          >
            <item.icon className="size-4 text-ink-400" />
            <span className="flex-1 truncate">{item.label}</span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-ink-500">{item.hint}</span>
            {i === safeIndex && <CornerDownLeft className="size-3.5 text-ink-400" />}
          </li>
        ))}
      </ul>
    </dialog>
  );
}
