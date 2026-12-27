// The Transactions column headers (spec 31, F80): Date, Description,
// Category, Account and Amount, lined up with the row columns. All but
// Account sort the list (Category by its full path, owner 2026-12-05); a
// second click flips the order. Spec 62: each has a funnel that opens its
// filter. The row is one Tab stop: Left and Right move between the buttons.
// Sizes match transaction-row.tsx.

import { useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Funnel } from "lucide-react";
import type { Account, IsoDate, TransactionSort } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { type CategoryIndex } from "@/lib/categories";
import { useRoving, type RovingItem } from "@/lib/roving";
import { Hint } from "@/components/ui/tooltip";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { AccountFilter, AmountFilter, CategoryFilter, DateFilter, DescriptionFilter } from "./column-filters";
import { FilterPopup } from "./filter-popup";
import { clickColumn, columnOf, filteredColumns, sortArrow, type FilterColumn, type ListView, type SortColumn } from "./list-view";

const LABEL = "text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase";
const BUTTON =
  "inline-flex h-7 cursor-pointer items-center rounded-md transition-colors outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50";

/** The header's buttons, left to right: the order the arrow keys move in. */
export const HEADER_BUTTONS = [
  "sort-date",
  "filter-date",
  "sort-name",
  "filter-name",
  "sort-category",
  "filter-category",
  "filter-account",
  "sort-amount",
  "filter-amount",
] as const;

/** Tailwind's `lg`: below it the account column, and so its filter, is hidden. */
const WIDE = "(min-width: 64rem)";

function useWide(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

function SortButton({
  column,
  label,
  sort,
  onSort,
  roving,
}: {
  column: SortColumn;
  label: string;
  sort: TransactionSort;
  onSort: (sort: TransactionSort) => void;
  roving: RovingItem;
}) {
  const active = columnOf(sort) === column;
  const next = clickColumn(sort, column);
  const Arrow = sortArrow(sort) === "down" ? ArrowDown : ArrowUp;
  return (
    <Hint label={s.listHeader.sortBy(s.listHeader.order[next] ?? next)}>
      <button
        {...roving}
        type="button"
        onClick={() => onSort(next)}
        aria-label={active ? `${label}, ${s.listHeader.order[sort] ?? sort}` : label}
        className={cn(LABEL, BUTTON, "-ms-1.5 gap-1 px-1.5", active && "text-foreground")}
      >
        {label}
        {/* Every sortable column shows it can sort; the active one shows which way. */}
        {active ? <Arrow className="size-3" strokeWidth={2.5} /> : <ArrowUpDown className="size-3 opacity-50" strokeWidth={2.25} />}
      </button>
    </Hint>
  );
}

export interface ColumnFilters {
  view: ListView;
  onChange: (view: ListView) => void;
  /** The column whose popover is open. */
  open: FilterColumn | null;
  onOpenChange: (open: FilterColumn | null) => void;
  search: string;
  onSearch: (search: string) => void;
  searchRef?: RefObject<HTMLInputElement | null>;
  index: CategoryIndex;
  accounts: Account[];
  walletId: number | null;
  /** Splitwise groups by account id (spec 65). */
  groupNames?: Map<number, string>;
  /** The shown period: the day filter stays inside it. */
  range: { from: IsoDate; to: IsoDate };
}

export function ListHeader(props: ColumnFilters) {
  const { view, onChange, open, onOpenChange, search, searchRef, index, accounts, walletId, groupNames, range } = props;
  const h = s.listHeader;
  const wide = useWide();
  const { list, item } = useRoving(HEADER_BUTTONS, {
    // One line of buttons, so Left and Right move through them.
    columns: HEADER_BUTTONS.length,
    skip: (i) => !wide && HEADER_BUTTONS[i] === "filter-account",
  });
  const roving = (button: (typeof HEADER_BUTTONS)[number]) => item(HEADER_BUTTONS.indexOf(button));
  const filtered = filteredColumns(view, search);
  const close = () => onOpenChange(null);
  const apply = (next: ListView) => {
    onChange(next);
    close();
  };
  const sortProps = (column: SortColumn) => ({
    column,
    sort: view.sort,
    onSort: (sort: TransactionSort) => onChange({ ...view, sort }),
    roving: roving(`sort-${column}`),
  });

  const funnel = (column: FilterColumn, label: string, popup: { className: string; align?: "start" | "end" }, children: ReactNode) => {
    const name = h.filterBy(label);
    const on = filtered[column];
    // Below `lg` the account choices sit in the Description popover.
    const narrowOn = column === "name" && !on && filtered.account;
    return (
      <Popover open={open === column && (wide || column !== "account")} onOpenChange={(next) => onOpenChange(next ? column : null)}>
        <Hint label={name}>
          <PopoverTrigger
            {...roving(`filter-${column}`)}
            data-filter={column}
            data-on={on || undefined}
            className={cn(BUTTON, "relative size-6 shrink-0 justify-center text-muted-foreground", on && "bg-secondary text-foreground")}
          >
            <Funnel className={cn("size-3", !on && "opacity-60")} strokeWidth={2.25} fill={on ? "currentColor" : "none"} />
            <span className="sr-only">{name}</span>
            {on && <span className="sr-only">, {h.filterOn}</span>}
            {(on || narrowOn) && (
              <span aria-hidden className={cn("absolute end-0 top-0 size-1.5 rounded-full bg-primary", narrowOn && "lg:hidden")} />
            )}
            {narrowOn && <span className="sr-only lg:hidden">, {h.filterOn}</span>}
          </PopoverTrigger>
        </Hint>
        <FilterPopup
          align={popup.align ?? "start"}
          aria-label={name}
          initialFocus={column === "name" ? searchRef : undefined}
          className={popup.className}
        >
          {children}
        </FilterPopup>
      </Popover>
    );
  };

  const accountProps = { view, onChange, accounts, walletId, groupNames };
  return (
    <div ref={list} role="toolbar" aria-label={h.toolbar} className="flex min-h-9 items-center gap-4 border-t border-border py-0.5 pe-3">
      {/* The rows' gutter (box and bubble), then their columns. Narrower windows lend it to Date and Description. */}
      <span className="w-2 shrink-0 xl:w-[62px]" />
      {/* Description drops to a second line when the two do not fit side by side. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 xl:gap-x-5">
        <div className="flex items-center gap-0.5">
          <SortButton {...sortProps("date")} label={h.date} />
          {funnel("date", h.date, { className: "w-[22rem]" }, <DateFilter view={view} range={range} onApply={apply} />)}
        </div>
        <div className="flex items-center gap-0.5">
          <SortButton {...sortProps("name")} label={h.description} />
          {funnel(
            "name",
            h.description,
            { className: "w-72" },
            <DescriptionFilter {...accountProps} search={search} onSearch={props.onSearch} searchRef={searchRef} onDone={close} />,
          )}
        </div>
      </div>
      <div className="flex w-36 shrink-0 items-center gap-0.5 px-3 xl:w-44">
        <SortButton {...sortProps("category")} label={h.category} />
        {funnel("category", h.category, { className: "w-72" }, <CategoryFilter value={view.categories} onChange={(categories) => onChange({ ...view, categories })} index={index} />)}
      </div>
      <div className="hidden w-32 shrink-0 items-center gap-1 lg:flex">
        <span className={cn(LABEL, filtered.account && "text-foreground")}>{h.account}</span>
        {funnel("account", h.account, { className: "w-64" }, <AccountFilter {...accountProps} />)}
      </div>
      <div className="flex w-28 shrink-0 items-center justify-end gap-0.5 xl:w-36">
        <SortButton {...sortProps("amount")} label={h.amount} />
        {funnel("amount", h.amount, { className: "w-72", align: "end" }, <AmountFilter view={view} onChange={onChange} onApply={apply} />)}
      </div>
      {/* The note and menu buttons. */}
      <span className="w-20 shrink-0" />
    </div>
  );
}
