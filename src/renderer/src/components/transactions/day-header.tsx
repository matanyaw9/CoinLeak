// The Transactions list's day header: the day's select-all box (spec 20),
// its date, and core's totals for it. Also the select-all box itself, which
// the list's top bar uses too.

import { memo } from "react";
import { Plus } from "lucide-react";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { formatDayLong, formatDayShort } from "@/lib/format";
import type { DayGroup } from "@/lib/day-groups";
import { Checkbox } from "@/components/ui/misc";
import { Money } from "@/components/common/money";
import { Hint } from "@/components/ui/tooltip";
import { checkedProp, type CheckState } from "./selection";

export const DayHeader = memo(function DayHeader({
  group,
  state,
  onToggle,
  onAddCash,
}: {
  group: DayGroup;
  /** Whether all, some or none of the day's rows are selected. */
  state: CheckState;
  onToggle: (ids: number[]) => void;
  /** The small "+": start an Add cash on this day. */
  onAddCash: (date: string) => void;
}) {
  const ids = group.rows.map((r) => r.id);
  const day = formatDayLong(group.date);
  return (
    <div data-day-header className="group/day flex items-center justify-between border-t border-border bg-secondary/45 pe-6">
      <span className="flex items-center gap-1">
        <SelectBox
          state={state}
          label={s.selectAll.day(day)}
          onToggle={() => onToggle(ids)}
          className="h-10"
          quiet
        />
        <span className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{day}</span>
      </span>
      <span className="flex items-center gap-3 text-xs text-muted-foreground">
        {group.income > 0 && <Money amount={group.income} sign className="text-[13px] text-status-on-track" />}
        {group.spent > 0 && (
          <span>
            <Money amount={group.spent} className="text-[13px] text-foreground/80" /> {s.transactions.daySpent}
          </span>
        )}
        {group.spent < 0 && (
          <span>
            <Money amount={-group.spent} sign className="text-[13px] text-status-on-track" /> {s.transactions.dayBack}
          </span>
        )}
        <Hint label={s.transactions.addCashOn(formatDayShort(group.date))}>
          <button
            type="button"
            tabIndex={-1}
            aria-label={s.transactions.addCashOn(formatDayShort(group.date))}
            onClick={() => onAddCash(group.date)}
            className="flex size-6 items-center justify-center rounded-full text-muted-foreground opacity-45 transition-opacity outline-none hover:bg-accent hover:text-foreground group-hover/day:opacity-100 group-data-[shot-hover]/day:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <Plus className="size-4" />
          </button>
        </Hint>
      </span>
    </div>
  );
});

/**
 * A select-all box, above the list and on each day. It sits in the rows'
 * gutter so it lines up with their checkboxes. `quiet` hides it until the
 * day is hovered, like the rows' boxes, or a row is selected (`data-selecting` on the list).
 */
export function SelectBox({
  state,
  label,
  onToggle,
  className,
  quiet,
}: {
  state: CheckState;
  label: string;
  onToggle: () => void;
  className?: string;
  quiet?: boolean;
}) {
  return (
    <span className={cn("flex w-[62px] shrink-0 items-center justify-center ps-6", className)}>
      <Checkbox
        checked={checkedProp(state)}
        aria-label={label}
        onClick={onToggle}
        className={cn(
          "size-5 rounded-[6px] border-[1.5px] [&_svg]:size-3.5",
          quiet && state === "none" && "opacity-0 group-hover/day:opacity-100 group-data-[selecting]/list:opacity-100 focus-visible:opacity-100",
        )}
      />
    </span>
  );
}
