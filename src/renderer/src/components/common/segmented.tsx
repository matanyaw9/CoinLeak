// Pill-shaped segmented control, like Spent's "Grouped / All" toggle.
// An option may carry a color (spec 54, F113): a dot always, a tint when chosen.

import type { ReactNode } from "react";
import type { CategoryKind } from "@shared/types";
import { cn } from "@/lib/utils";

/** The classes of one color: its dot, and the chosen look. Written out in full so Tailwind sees them. */
export interface Tone {
  dot: string;
  on: string;
}

/** Spending warm red, income green, between my pockets yellow (spec 54). */
export const KIND_TONES: Record<CategoryKind, Tone> = {
  expense: { dot: "bg-status-over", on: "bg-status-over/20 ring-1 ring-status-over/60" },
  income: { dot: "bg-status-on-track", on: "bg-status-on-track/20 ring-1 ring-status-on-track/60" },
  transfer: { dot: "bg-kind-transfer", on: "bg-kind-transfer/25 ring-1 ring-kind-transfer/70" },
};

export function ToneDot({ tone }: { tone: Tone }) {
  return <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", tone.dot)} />;
}

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  tone?: Tone;
  /** Shown as a hover hint. */
  title?: string;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
  label,
}: {
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  label?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex items-center rounded-full bg-secondary p-1", className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-full px-3.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              on
                ? cn("font-medium text-foreground", o.tone ? o.tone.on : "bg-card shadow-sm shadow-black/5 dark:bg-foreground/14")
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.tone && <ToneDot tone={o.tone} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
