"use client";

import Link from "next/link";
import { X } from "lucide-react";
import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { cx } from "@/lib/format";

/* ---------------------------------- Button ---------------------------------- */

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

const variants: Record<Variant, string> = {
  primary: "bg-ember-500 text-ink-950 hover:bg-ember-400 active:bg-ember-600 font-semibold",
  secondary: "bg-ink-800 text-ink-100 hover:bg-ink-700 border border-ink-700",
  ghost: "text-ink-200 hover:bg-ink-800 hover:text-ink-50",
  danger: "bg-rose-900 text-rose-400 hover:bg-[#45191b] border border-[#5a2224]",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] gap-1.5 rounded-lg",
  md: "h-10 px-4 text-sm gap-2 rounded-[10px]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", icon, loading, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cx(
        "inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner /> : icon}
      {children}
    </button>
  );
});

export function ButtonLink({ href, variant = "secondary", size = "md", icon, children, className }: { href: string; variant?: Variant; size?: Size; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cx("inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-colors", variants[variant], sizes[size], className)}>
      {icon}
      {children}
    </Link>
  );
}

export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx("inline-flex size-8 items-center justify-center rounded-lg text-ink-300 transition-colors hover:bg-ink-800 hover:text-ink-50 disabled:opacity-40", className)}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx("inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

/* ---------------------------------- Badge ----------------------------------- */

type Tone = "neutral" | "ember" | "sage" | "azure" | "amber" | "rose";
const tones: Record<Tone, string> = {
  neutral: "bg-ink-800 text-ink-300 border-ink-700",
  ember: "bg-ember-900 text-ember-300 border-[#5a2c18]",
  sage: "bg-sage-900 text-sage-400 border-[#25402c]",
  azure: "bg-azure-900 text-azure-400 border-[#21354d]",
  amber: "bg-amber-900 text-amber-400 border-[#4a3a17]",
  rose: "bg-rose-900 text-rose-400 border-[#5a2224]",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-none tracking-wide", tones[tone], className)}>
      {children}
    </span>
  );
}

/* ---------------------------------- Panel ----------------------------------- */

export function Panel({ children, className, as: As = "section" }: { children: ReactNode; className?: string; as?: "section" | "div" | "article" }) {
  return <As className={cx("rounded-[var(--radius-panel)] border border-ink-800 bg-ink-900 shadow-[var(--shadow-panel)]", className)}>{children}</As>;
}

export function PanelHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-800 px-5 py-4">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-ink-50">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-ink-400">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/* -------------------------------- Page header ------------------------------- */

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 pb-6">
      <div className="min-w-0">
        {eyebrow && <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.18em] text-ink-400">{eyebrow}</div>}
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-ink-50 sm:text-[32px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[14px] text-ink-300">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/* -------------------------------- Empty state ------------------------------- */

export function EmptyState({ icon, title, description, action, className }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx("flex flex-col items-center justify-center rounded-[var(--radius-panel)] border border-dashed border-ink-700 px-6 py-14 text-center", className)}>
      {icon && <div className="mb-4 flex size-12 items-center justify-center rounded-xl bg-ink-800 text-ink-300">{icon}</div>}
      <h3 className="text-[15px] font-semibold text-ink-100">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-[13px] text-ink-400">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ---------------------------------- Fields ---------------------------------- */

/** Fields are full width unless the caller sets its own width (w-…). */
const widthOf = (className?: string) => (/(^|\s)w-/.test(className ?? "") ? "" : "w-full");

const fieldBase =
  "rounded-[10px] border border-ink-700 bg-ink-850 px-3 text-sm text-ink-50 placeholder:text-ink-500 transition-colors hover:border-ink-600 focus:border-ember-500 focus:outline-none";

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[13px] font-medium text-ink-200">
        {label}
      </label>
      {children}
      {hint && <p className="text-[12px] text-ink-400">{hint}</p>}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(fieldBase, widthOf(className), "h-10", className)} {...rest} />;
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(fieldBase, widthOf(className), "h-10 appearance-none bg-[length:12px] bg-[right_12px_center] bg-no-repeat pr-8", className)} style={{ backgroundImage: "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23a39b92' stroke-width='1.5'><path d='M3 4.5 6 7.5 9 4.5'/></svg>\")" }} {...rest}>
      {children}
    </select>
  );
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx(fieldBase, widthOf(className), "min-h-24 py-2.5 leading-relaxed", className)} {...rest} />;
});

/* ---------------------------------- Dialog ---------------------------------- */

/**
 * Native <dialog> for focus trapping, Escape and backdrop for free.
 * Closes itself when its route is hidden by Next's <Activity> navigation.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // showModal() focuses the first focusable element (the close button).
      // Prefer an explicit autofocus target, then the first form field.
      d.querySelector<HTMLElement>("[data-autofocus], input:not([type=hidden]):not([type=checkbox]), textarea, select")?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);

  // When the route is hidden (Activity), close transient dialogs.
  useLayoutEffect(() => () => {
    if (ref.current?.open) onCloseRef.current();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={() => open && onClose()}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cx(
        "m-auto w-[calc(100%-2rem)] rounded-2xl border border-ink-700 bg-ink-900 p-0 text-ink-100 shadow-2xl backdrop:bg-transparent",
        size === "sm" && "max-w-md",
        size === "md" && "max-w-lg",
        size === "lg" && "max-w-3xl",
      )}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-5">
            <div>
              <h2 id={titleId} className="text-[17px] font-semibold text-ink-50">
                {title}
              </h2>
              {description && <div className="mt-1 text-[13px] text-ink-400">{description}</div>}
            </div>
            <IconButton label="Close" onClick={onClose} className="-mr-1 -mt-1">
              <X className="size-4" />
            </IconButton>
          </div>
          {children && <div className="overflow-y-auto px-5 pb-5">{children}</div>}
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-ink-800 px-5 py-4">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/* --------------------------------- Progress --------------------------------- */

export function Meter({ value, max = 1, className, label }: { value: number; max?: number; className?: string; label?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} className={cx("h-1.5 w-full overflow-hidden rounded-full bg-ink-800", className)}>
      <div className="h-full rounded-full bg-ember-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-ink-700 bg-ink-850 px-1.5 py-0.5 font-mono text-[10px] text-ink-300">{children}</kbd>;
}

/* ---------------------------------- Page ------------------------------------ */

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8 lg:px-10", className)}>{children}</div>;
}

export function LoadError({ message }: { message: string }) {
  return (
    <div role="alert" className="rounded-xl border border-[#5a2224] bg-rose-900 p-4 text-[13px] text-rose-400">
      <p className="font-semibold">Local storage is unavailable</p>
      <p className="mt-1 text-rose-400/80">{message} Private browsing modes and some privacy settings block IndexedDB, which Kiln Studio uses to keep your work in this browser.</p>
    </div>
  );
}
