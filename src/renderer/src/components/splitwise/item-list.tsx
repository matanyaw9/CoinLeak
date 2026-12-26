// The left side of the Match Splitwise screen (spec 65): the expenses the user
// paid and the settle-ups. One Tab stop; arrow keys move and choose, Enter or
// Right goes to the payments.

import { Banknote, Check, CircleHelp, History, PiggyBank, Sparkles } from "lucide-react";
import type { SharedItem } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { formatDateNumeric } from "@/lib/format";
import { useRoving } from "@/lib/roving";
import { itemAmount, whoLine } from "./match-view";

export function ItemList({
  items,
  current,
  showGroup,
  onChoose,
  onClickItem,
  onEnter,
  onToPayments,
}: {
  items: SharedItem[];
  current: SharedItem | undefined;
  /** Several groups are listed, so each line names its own. */
  showGroup: boolean;
  onChoose: (item: SharedItem, index: number) => void;
  /** With the mouse, once it is the chosen one. */
  onClickItem: () => void;
  onEnter: (shift: boolean) => void;
  onToPayments: () => void;
}) {
  const { list, item: roving } = useRoving(items.map((i) => i.id));
  return (
    <div ref={list} role="listbox" aria-label={s.match.expenses} className="min-h-0 flex-1 overflow-y-auto p-2">
      {items.map((item, i) => {
        const keys = roving(i);
        const on = item.id === current?.id;
        return (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={on}
            data-match-item={item.id}
            {...keys}
            // The chosen line is the Tab stop, also after a click elsewhere chose it.
            tabIndex={on ? 0 : -1}
            onFocus={() => {
              keys.onFocus();
              onChoose(item, i);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault();
                // A held key answers one, not the whole list.
                if (!e.repeat) onEnter(e.shiftKey);
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                onToPayments();
              } else keys.onKeyDown(e);
            }}
            onClick={() => {
              onChoose(item, i);
              onClickItem();
            }}
            className={cn(
              "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
              on && "bg-primary/10 hover:bg-primary/12",
              item.historyFrom !== null && "opacity-50",
            )}
          >
            <Mark item={item} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                <bdi>{item.description}</bdi>
              </span>
              <span className="flex min-w-0 gap-1.5 text-xs text-muted-foreground">
                <span className="shrink-0 tabular-nums">{formatDateNumeric(item.date)}</span>
                <span dir="auto" className="truncate">
                  {whoLine(item)}
                </span>
              </span>
              <span className="flex min-w-0 gap-1.5 text-xs text-muted-foreground">
                {showGroup && (
                  <span dir="auto" className="truncate">
                    {item.group}
                  </span>
                )}
                {item.kind === "expense" && <span className="truncate">{item.category}</span>}
                {item.historyFrom !== null && <span className="shrink-0 rounded-full bg-secondary px-2 text-[11px] font-medium">{s.match.ask.oldChip}</span>}
                {item.moneyBack && <span className="truncate">{s.match.less}</span>}
                {item.payment && (
                  <span dir="auto" className="truncate">
                    → {item.payment.description}
                  </span>
                )}
              </span>
            </span>
            <span className="shrink-0 text-end">
              <span className="num block text-[15px]" dir="ltr">
                {item.kind === "payment" && (item.money ?? 0) > 0 && "+"}
                {itemAmount(item)}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Mark({ item }: { item: SharedItem }) {
  if (item.historyFrom !== null) return <History className="size-4 shrink-0 text-muted-foreground" strokeWidth={2} aria-label={s.match.ask.oldChip} />;
  if (item.moneyBack) return <PiggyBank className="size-4 shrink-0 text-status-on-track" strokeWidth={2} aria-label={s.match.less} />;
  if (item.state === "matched") return <Check className="size-4 shrink-0 text-status-on-track" strokeWidth={2.5} aria-label={s.match.tab.matched} />;
  if (item.state === "out") return <Banknote className="size-4 shrink-0 text-muted-foreground" strokeWidth={2} aria-label={s.match.tab.out} />;
  return item.payment ? (
    <Sparkles className="size-4 shrink-0 text-primary" strokeWidth={2} aria-label={s.match.suggested} />
  ) : (
    <CircleHelp className="size-4 shrink-0 text-status-heads-up" strokeWidth={2} aria-label={s.match.tab.open} />
  );
}
