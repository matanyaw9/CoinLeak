// The clear matches CoinLeak found (spec 65), side by side, so the user sees each
// before it counts. All start ticked; only the ticked ones are sent.

import { useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import type { Account, SharedItem, SharedPayment } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { formatDateNumeric, formatForeign } from "@/lib/format";
import { useRoving } from "@/lib/roving";
import { AccountChip } from "@/components/common/chips";
import { Money } from "@/components/common/money";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { itemAmount, whoLine, type Suggestion } from "./match-view";

export function ReviewDialog({
  suggestions,
  accountById,
  busy,
  onClose,
  onMatch,
}: {
  /** As they were when the dialog opened. */
  suggestions: Suggestion[];
  accountById: Map<number, Account>;
  busy: boolean;
  onClose: () => void;
  onMatch: (pairs: { id: number; bankId: number }[]) => void;
}) {
  const [wrong, setWrong] = useState<ReadonlySet<number>>(new Set());
  const right = suggestions.filter((x) => !wrong.has(x.item.id));
  const { list, item: roving } = useRoving(suggestions.map((x) => x.item.id));
  const toggle = (id: number) =>
    setWrong((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col p-0" closeLabel={s.shared.cancel}>
        <div className="px-7 pt-7">
          <DialogTitle>{s.match.reviewTitle}</DialogTitle>
          <DialogDescription className="mt-1.5">{s.match.reviewBody}</DialogDescription>
          <div className="mt-4 grid grid-cols-[1.25rem_1fr_1rem_1fr] gap-4 px-3 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            <span />
            <span>{s.match.incoming}</span>
            <span />
            <span>{s.match.inCoinLeak}</span>
          </div>
        </div>
        <div ref={list} className="mt-1 min-h-0 flex-1 overflow-y-auto px-7">
          {suggestions.map(({ item, payment }, i) => {
            const on = !wrong.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                {...roving(i)}
                onClick={() => toggle(item.id)}
                className={cn(
                  "grid w-full grid-cols-[1.25rem_1fr_1rem_1fr] items-center gap-4 rounded-xl border-b border-border px-3 py-2.5 text-start text-sm transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
                  !on && "opacity-50",
                )}
              >
                <span className={cn("flex size-5 items-center justify-center rounded-md border-[1.5px]", on ? "border-primary bg-primary text-primary-foreground" : "border-foreground/30")}>
                  {on && <Check className="size-3.5" strokeWidth={3} />}
                </span>
                <Side name={item.description} date={item.date} detail={<bdi>{whoLine(item)}</bdi>}>
                  <span className="num" dir="ltr">
                    {itemAmount(item)}
                  </span>
                </Side>
                <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
                <Side name={payment.description} date={payment.date} detail={apart(item, payment)} account={accountById.get(payment.accountId)}>
                  <Money amount={Math.abs(payment.amount)} sign={payment.amount > 0} />
                  {payment.originalAmount !== null && payment.originalCurrency && (
                    <span className="num block text-[11px] text-muted-foreground" dir="ltr">
                      {formatForeign(payment.originalAmount, payment.originalCurrency)}
                    </span>
                  )}
                </Side>
              </button>
            );
          })}
        </div>
        <div className="flex justify-end gap-2 px-7 py-5">
          <Button variant="ghost" onClick={onClose}>
            {s.shared.cancel}
          </Button>
          <Button disabled={busy || right.length === 0} onClick={() => onMatch(right.map((x) => ({ id: x.item.id, bankId: x.payment.id })))}>
            {s.match.reviewMatch(right.length)}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Side({ name, date, detail, account, children }: { name: string; date: string; detail: React.ReactNode; account?: Account; children: React.ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">
          <bdi>{name}</bdi>
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          <span className="tabular-nums">{formatDateNumeric(date)}</span> · {detail}
        </span>
        {account && <AccountChip account={account} className="mt-1" />}
      </span>
      <span className="shrink-0 text-end text-[15px]">{children}</span>
    </span>
  );
}

function apart(item: SharedItem, payment: SharedPayment): string {
  const days = Math.round(Math.abs(Date.parse(item.date) - Date.parse(payment.date)) / 86_400_000);
  return days === 0 ? s.match.sameDay : s.match.daysApart(days);
}
