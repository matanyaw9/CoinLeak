// The active Transactions filters as chips, with an X each and "Clear all"
// (spec 17, F23). Spec 31 moved the sort to the column headers, and spec 62
// the filters too: see list-header.tsx and column-filters.tsx.

import { CircleOff, X } from "lucide-react";
import type { PaidWith } from "@shared/types";
import { s } from "@/strings";
import { colorOf } from "@/lib/categories";
import type { FilterChip, ListView } from "./list-view";
import { PAID_WITH_ICON } from "./row-menu-entries";

export function FilterChips({
  chips,
  onChange,
  onClearSearch,
  onClearAll,
}: {
  chips: FilterChip[];
  onChange: (view: ListView) => void;
  onClearSearch: () => void;
  onClearAll: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 px-6 pb-4">
      <span className="text-sm text-muted-foreground">{s.transactions.filteredBy}</span>
      {chips.map((chip) => (
        <span
          key={chip.key}
          className="inline-flex h-8 items-center gap-2 rounded-full border border-border bg-background ps-3 pe-1 text-sm font-medium"
        >
          <span dir="auto" className="inline-flex items-center gap-2">
            {chip.category !== undefined && (
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colorOf(chip.category) }} />
            )}
            {chip.category?.emoji && <span className="leading-none">{chip.category.emoji}</span>}
            {chip.paidWith !== undefined && <PaidWithIcon id={chip.paidWith} />}
            {chip.text}
          </span>
          <button
            type="button"
            aria-label={s.txTools.filter.remove(chip.text)}
            onClick={() => (chip.clearsSearch ? onClearSearch() : onChange(chip.remove))}
            className="flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <X className="size-3.5" />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={onClearAll}
        className="ms-1 rounded-full px-2 py-1 text-sm text-muted-foreground underline-offset-2 transition-colors outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {s.txTools.filter.clearAll}
      </button>
    </div>
  );
}

/** The small icon of a "paid with" filter chip; Not set has its own. */
function PaidWithIcon({ id }: { id: PaidWith | null }) {
  const Icon = id === null ? CircleOff : PAID_WITH_ICON[id];
  return <Icon className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />;
}
