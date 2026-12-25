"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cx } from "@/lib/format";
import { THUMB_H, THUMB_W, updateLayer, type FontId, type Layer, type ThumbnailDoc } from "@/lib/thumbnail/model";
import { drawThumbnail, hitTest, layerBounds, type Bounds, type ImageSource } from "@/lib/thumbnail/render";
import { useThumbnail } from "@/stores/thumbnail";

let measureCtx: CanvasRenderingContext2D | null = null;
function measurer(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  measureCtx ??= document.createElement("canvas").getContext("2d");
  return measureCtx;
}

/** Bounds of every layer in canvas units (text layers measured with their fonts). */
export function useLayerBounds(doc: ThumbnailDoc, fonts: Record<FontId, string> | null, fontsReady: boolean): Map<string, Bounds> {
  return useMemo(() => {
    const m = new Map<string, Bounds>();
    const ctx = measurer();
    for (const l of doc.layers) m.set(l.id, ctx && fonts ? layerBounds(ctx, l, fonts) : { x: l.x, y: l.y, w: l.w, h: l.h });
    return m;
    // fontsReady: re-measure once the fonts have loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, fonts, fontsReady]);
}

type Handle = { sx: -1 | 0 | 1; sy: -1 | 0 | 1 };
const HANDLES: (Handle & { key: string; cursor: string })[] = [
  { key: "nw", sx: -1, sy: -1, cursor: "nwse-resize" },
  { key: "n", sx: 0, sy: -1, cursor: "ns-resize" },
  { key: "ne", sx: 1, sy: -1, cursor: "nesw-resize" },
  { key: "e", sx: 1, sy: 0, cursor: "ew-resize" },
  { key: "se", sx: 1, sy: 1, cursor: "nwse-resize" },
  { key: "s", sx: 0, sy: 1, cursor: "ns-resize" },
  { key: "sw", sx: -1, sy: 1, cursor: "nesw-resize" },
  { key: "w", sx: -1, sy: 0, cursor: "ew-resize" },
];

const SNAP = 10;

type Drag =
  | { kind: "move"; id: string; px: number; py: number; start: Layer }
  | { kind: "resize"; id: string; px: number; py: number; start: Layer; bounds: Bounds; handle: Handle; keepRatio: boolean };

export function Stage({
  doc,
  images,
  fonts,
  fontsReady,
  safeArea,
  onEditText,
}: {
  doc: ThumbnailDoc;
  images: Map<string, ImageSource | "missing">;
  fonts: Record<FontId, string> | null;
  fontsReady: boolean;
  safeArea: boolean;
  onEditText: () => void;
}) {
  const selection = useThumbnail((s) => s.selection);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const drag = useRef<Drag | null>(null);
  const bounds = useLayerBounds(doc, fonts, fontsReady);
  const s = width / THUMB_W;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !width || !fonts) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(width * dpr);
    c.height = Math.round(((width * THUMB_H) / THUMB_W) * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    drawThumbnail(ctx, doc, { scale: c.width / THUMB_W, images, fonts, placeholders: true });
  }, [doc, images, fonts, fontsReady, width]);

  const toCanvas = (e: React.PointerEvent) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !s) return;
    const st = useThumbnail.getState();
    const p = toCanvas(e);
    const handleKey = (e.target as HTMLElement).dataset.handle;
    const sel = st.doc?.layers.find((l) => l.id === st.selection);
    if (handleKey && sel && !sel.locked) {
      const handle = HANDLES.find((h) => h.key === handleKey)!;
      drag.current = { kind: "resize", id: sel.id, px: p.x, py: p.y, start: sel, bounds: bounds.get(sel.id)!, handle, keepRatio: e.shiftKey || sel.type === "image" };
    } else {
      // Topmost visible, unlocked layer under the pointer.
      const hit = [...doc.layers].reverse().find((l) => !l.hidden && !l.locked && hitTest(bounds.get(l.id)!, l.rotation, p.x, p.y));
      st.select(hit?.id ?? null);
      if (!hit) return;
      drag.current = { kind: "move", id: hit.id, px: p.x, py: p.y, start: hit };
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    st.beginGesture();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const st = useThumbnail.getState();
    if (!d || !st.doc) return;
    const p = toCanvas(e);
    const dx = p.x - d.px;
    const dy = p.y - d.py;
    if (d.kind === "move") {
      const b = bounds.get(d.id)!;
      let x = d.start.x + dx;
      let y = d.start.y + dy;
      let gx: number | null = null;
      let gy: number | null = null;
      if (!e.altKey) {
        // Snap the layer's edges or centre to the canvas edges and centre lines.
        for (const target of [0, THUMB_W / 2, THUMB_W]) {
          for (const off of [0, b.w / 2, b.w]) {
            if (gx === null && Math.abs(x + off - target) < SNAP) {
              x = target - off;
              gx = target;
            }
          }
        }
        for (const target of [0, THUMB_H / 2, THUMB_H]) {
          for (const off of [0, b.h / 2, b.h]) {
            if (gy === null && Math.abs(y + off - target) < SNAP) {
              y = target - off;
              gy = target;
            }
          }
        }
      }
      setGuides({ x: gx, y: gy });
      st.preview(updateLayer(st.doc, d.id, { x: Math.round(x), y: Math.round(y) }));
    } else {
      const { start, bounds: b, handle } = d;
      const r = (start.rotation * Math.PI) / 180;
      const cos = Math.cos(r);
      const sin = Math.sin(r);
      // Pointer movement in the layer's own (rotated) axes.
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      let w = handle.sx ? Math.max(16, b.w + handle.sx * lx) : b.w;
      let h = handle.sy ? Math.max(16, b.h + handle.sy * ly) : b.h;
      if ((d.keepRatio || e.shiftKey) && handle.sx && handle.sy) {
        const k = Math.max(w / b.w, h / b.h);
        w = b.w * k;
        h = b.h * k;
      }
      // Keep the opposite edge or corner where it was.
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      const ax = (-handle.sx * b.w) / 2;
      const ay = (-handle.sy * b.h) / 2;
      const anchorX = cx + ax * cos - ay * sin;
      const anchorY = cy + ax * sin + ay * cos;
      const nx = (-handle.sx * w) / 2;
      const ny = (-handle.sy * h) / 2;
      const ncx = anchorX - (nx * cos - ny * sin);
      const ncy = anchorY - (nx * sin + ny * cos);
      const patch: Partial<Layer> = start.type === "text" ? { x: Math.round(ncx - w / 2), y: Math.round(ncy - b.h / 2), w: Math.round(w) } : { x: Math.round(ncx - w / 2), y: Math.round(ncy - h / 2), w: Math.round(w), h: Math.round(h) };
      st.preview(updateLayer(st.doc, d.id, patch));
    }
  };

  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    setGuides({ x: null, y: null });
    useThumbnail.getState().endGesture();
  };

  const sel = doc.layers.find((l) => l.id === selection);
  const sb = sel ? bounds.get(sel.id) : undefined;

  return (
    <div
      ref={wrap}
      className="relative w-full touch-none select-none overflow-hidden rounded-lg bg-ink-950 ring-1 ring-ink-800"
      style={{ aspectRatio: `${THUMB_W} / ${THUMB_H}` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => sel?.type === "text" && onEditText()}
      role="application"
      aria-label="Thumbnail canvas. Click a layer to select it, drag to move it; arrow keys nudge the selected layer."
    >
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      {safeArea && s > 0 && (
        <div
          className="pointer-events-none absolute rounded border border-dashed border-amber-400/80 bg-amber-400/10"
          style={{ left: 1100 * s, top: 640 * s, width: 160 * s, height: 64 * s }}
          title="YouTube shows the video length about here (approximate)"
        >
          <span className="absolute -top-5 right-0 whitespace-nowrap text-[10px] text-amber-400">Video length badge</span>
        </div>
      )}
      {guides.x !== null && <div className="pointer-events-none absolute top-0 h-full w-px bg-ember-400" style={{ left: guides.x * s }} />}
      {guides.y !== null && <div className="pointer-events-none absolute left-0 h-px w-full bg-ember-400" style={{ top: guides.y * s }} />}
      {sel && sb && !sel.hidden && (
        <div
          className={cx("pointer-events-none absolute outline outline-2 outline-ember-400", sel.locked && "outline-dashed")}
          style={{ left: sb.x * s, top: sb.y * s, width: sb.w * s, height: sb.h * s, transform: `rotate(${sel.rotation}deg)` }}
        >
          {!sel.locked &&
            HANDLES.filter((h) => sel.type !== "text" || h.sy === 0).map((h) => (
              <span
                key={h.key}
                data-handle={h.key}
                className="pointer-events-auto absolute size-3 rounded-sm border border-ink-950 bg-ember-400"
                style={{ left: `calc(${(h.sx + 1) * 50}% - 6px)`, top: `calc(${(h.sy + 1) * 50}% - 6px)`, cursor: h.cursor }}
              />
            ))}
        </div>
      )}
    </div>
  );
}

/** Small, non-interactive render of the thumbnail at a given width (for size previews). */
export function ThumbPreview({ doc, images, fonts, width, label, badge }: { doc: ThumbnailDoc; images: Map<string, ImageSource | "missing">; fonts: Record<FontId, string> | null; width: number; label: string; badge: string | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !fonts) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(width * dpr);
    c.height = Math.round(((width * THUMB_H) / THUMB_W) * dpr);
    const ctx = c.getContext("2d");
    if (ctx) drawThumbnail(ctx, doc, { scale: c.width / THUMB_W, images, fonts, placeholders: false });
  }, [doc, images, fonts, width]);
  return (
    <figure className="shrink-0">
      <div className="relative overflow-hidden rounded-md" style={{ width, height: (width * THUMB_H) / THUMB_W }}>
        <canvas ref={ref} className="h-full w-full" aria-label={label} role="img" />
        {badge && <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 font-mono text-[10px] leading-4 text-white">{badge}</span>}
      </div>
      <figcaption className="mt-1 text-[11px] text-ink-500">{label}</figcaption>
    </figure>
  );
}
