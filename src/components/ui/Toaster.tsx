"use client";

import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useToasts } from "@/stores/toasts";
import { cx } from "@/lib/format";

export function Toaster() {
  const { toasts, dismiss } = useToasts();
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const Icon = t.tone === "success" ? CheckCircle2 : t.tone === "error" ? AlertCircle : Info;
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.18 }}
              role={t.tone === "error" ? "alert" : "status"}
              className="pointer-events-auto flex items-start gap-3 rounded-xl border border-ink-700 bg-ink-850/95 p-3.5 shadow-2xl backdrop-blur"
            >
              <Icon className={cx("mt-0.5 size-4 shrink-0", t.tone === "success" && "text-sage-400", t.tone === "error" && "text-rose-400", t.tone === "neutral" && "text-ink-300")} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-ink-50">{t.title}</p>
                {t.description && <p className="mt-0.5 text-[12px] text-ink-400">{t.description}</p>}
                {t.action && (
                  <button type="button" onClick={() => { t.action?.run(); dismiss(t.id); }} className="mt-2 text-[12px] font-semibold text-ember-400 hover:text-ember-300">
                    {t.action.label}
                  </button>
                )}
              </div>
              <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="text-ink-400 hover:text-ink-100">
                <X className="size-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
