// The title, search box and sort list above each side of the Splitwise page (spec 65).

import type { ReactNode } from "react";
import { Search, type LucideIcon } from "lucide-react";
import { s } from "@/strings";
import { Input } from "@/components/ui/misc";

export function ListTools<T extends keyof typeof s.match.sortBy>({
  search,
  onSearch,
  placeholder,
  sorts,
  sort,
  onSort,
  filter,
}: {
  search: string;
  onSearch: (text: string) => void;
  placeholder: string;
  sorts: readonly T[];
  sort: T;
  onSort: (sort: T) => void;
  /** One more control, between the search and the sort. */
  filter?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input dir="auto" value={search} onChange={(e) => onSearch(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="ps-9" />
      </div>
      {filter}
      <select
        value={sort}
        onChange={(e) => onSort(sorts.find((o) => o === e.target.value) ?? sort)}
        aria-label={s.match.sort}
        className="h-9 shrink-0 rounded-lg border border-border bg-popover px-2 text-sm text-popover-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {sorts.map((o) => (
          <option key={o} value={o}>
            {s.match.sortBy[o]}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Which way it goes: something new comes in (left) and finds its place in what is here (right). */
export function PaneTitle({ icon: Icon, label, title, children }: { icon: LucideIcon; label: string; title: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
        <Icon className="size-5" strokeWidth={1.75} aria-hidden />
      </span>
      <div className="shrink-0">
        <p className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{label}</p>
        <h2 className="truncate font-heading text-xl leading-tight tracking-tight">{title}</h2>
      </div>
      <p className="min-w-0 flex-1 truncate text-end text-sm text-muted-foreground">{children}</p>
    </div>
  );
}
