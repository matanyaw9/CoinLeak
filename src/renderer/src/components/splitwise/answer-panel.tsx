// The right side of the Splitwise page (spec 65) for an expense: one question, how
// it was paid. Find the payment
// opens the full list (payment-panel.tsx) for who wants to be exact.

import { useMemo, useRef, useState, type ReactNode } from "react";
import { Banknote, CircleHelp, CreditCard, History, Search, type LucideIcon } from "lucide-react";
import type { Category, SharedItem } from "@shared/types";
import { s } from "@/strings";
import { formatDateNumeric, formatForeign } from "@/lib/format";
import { useCategories } from "@/lib/hooks";
import { indexCategories } from "@/lib/categories";
import { KeyHint } from "@/components/common/key-hint";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PaneTitle } from "./list-tools";
import { itemAmount, notForMe } from "./match-view";

const q = s.match.ask;
const ON_PRIMARY = "border-primary-foreground/35 text-primary-foreground/85";

export function AnswerPanel({
  item,
  busy,
  onTakeOff,
  onOwn,
  onFind,
  onCashKey,
  onBack,
}: {
  item: SharedItem;
  busy: boolean;
  /** `all`: every one of this name, new ones too. */
  onTakeOff: (category: Pick<Category, "id" | "name">, all: boolean) => void;
  /** `category`: the name of where the share goes. */
  onOwn: (own: boolean, category?: string) => void;
  onFind: () => void;
  /** Shift+Enter, also on another answer's button. */
  onCashKey: () => void;
  onBack: () => void;
}) {
  const categories = useCategories().data;
  const index = useMemo(() => indexCategories(categories ?? []), [categories]);
  const category = item.categoryId === null ? undefined : index.byId.get(item.categoryId);
  const share = item.share === null ? null : formatForeign(item.share, item.currency);
  const owed = formatForeign(item.owed ?? 0, item.currency);
  return (
    <div
      data-answer-side=""
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(e) => {
        // Not from a picker or a dialog opened here.
        if (!e.currentTarget.contains(e.target as Node)) return;
        if (e.key === "Enter" && e.shiftKey) {
          e.preventDefault();
          if (!e.repeat) onCashKey();
        }
        if (e.key !== "ArrowLeft") return;
        e.preventDefault();
        onBack();
      }}
    >
      <div className="border-b border-border px-5 py-4">
        <PaneTitle icon={CreditCard} label={q.step} title={q.title}>
          <WhyItMatters />
        </PaneTitle>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
        {item.state === "out" ? (
          <Choice icon={item.moneyBack ? CreditCard : Banknote} title={item.moneyBack ? q.tracked : q.cash} body={item.moneyBack ? q.trackedDone(owed) : cashDone(item, share)}>
            <Button data-answer="" variant="outline" disabled={busy} onClick={() => onOwn(false)}>
              {s.match.askAgain}
            </Button>
          </Choice>
        ) : (
          <>
            {item.historyFrom !== null && (
              <p className="flex gap-2.5 rounded-2xl bg-status-heads-up/12 px-4 py-3 text-sm text-pretty">
                <History className="mt-0.5 size-4 shrink-0 text-status-heads-up" aria-hidden />
                {q.old(formatDateNumeric(item.historyFrom))}
              </p>
            )}
            {!category && <p className="px-1 text-sm text-pretty text-muted-foreground">{q.needsCategory}</p>}
            <TakeOff key={item.id} item={item} category={category} owed={owed} busy={busy} onTakeOff={onTakeOff} />
            <Choice icon={Banknote} title={q.cash} body={cashBody(item, share)}>
              <Button data-answer="cash" variant="outline" disabled={busy || (Boolean(item.share) && !category)} onClick={() => onOwn(true, category?.name)}>
                {item.share ? q.cashDo(share ?? "") : q.cashNothing}
                <KeyHint keys="Shift+Enter" />
              </Button>
            </Choice>
          </>
        )}
      </div>
      {item.state === "open" && (
        <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3">
          <span className="text-xs text-pretty text-muted-foreground">{q.findHint}</span>
          <Button variant="ghost" size="sm" onClick={onFind}>
            <Search />
            {q.find}
          </Button>
        </div>
      )}
    </div>
  );
}

function trackedBody(item: SharedItem, owed: string): string {
  if (notForMe(item)) return q.trackedNone(owed);
  // Several people paid, and the file does not say how much was the user's.
  return item.money === null ? q.trackedUnknown(owed) : q.trackedBody(itemAmount(item), owed);
}

function cashBody(item: SharedItem, share: string | null): string {
  if (notForMe(item)) return q.cashNone;
  return share === null ? q.cashUnknown : q.cashBody(share);
}

function cashDone(item: SharedItem, share: string | null): string {
  return item.share && share ? q.cashDone(share) : cashBody(item, share);
}

function Choice({ icon: Icon, title, body, children }: { icon: LucideIcon; title: string; body: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border px-4 py-3.5">
      <div className="flex gap-3">
        <Icon className="mt-0.5 size-5 shrink-0 text-primary" strokeWidth={1.75} aria-hidden />
        <div className="min-w-0 flex-1">
          <h3 className="font-medium">{title}</h3>
          <p className="mt-0.5 text-sm text-pretty text-muted-foreground">{body}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>
        </div>
      </div>
    </section>
  );
}

/** The payment counts in full already, so what the others owe comes off, in the expense's category. */
function TakeOff({ item, category, owed, busy, onTakeOff }: { item: SharedItem; category: Category | undefined; owed: string; busy: boolean; onTakeOff: (category: Category, all: boolean) => void }) {
  const [asking, setAsking] = useState(false);
  const onlyThis = useRef<HTMLButtonElement>(null);
  const answer = (chosen: Category, all: boolean) => {
    setAsking(false);
    onTakeOff(chosen, all);
  };
  // One that comes again (the rent, or more of this name waiting) may be a rule.
  const mayRepeat = notForMe(item) || item.alike > 1;
  return (
    <Choice icon={CreditCard} title={q.tracked} body={trackedBody(item, owed)}>
      <Button data-answer="card" disabled={busy || !category} onClick={() => category && (mayRepeat ? setAsking(true) : answer(category, false))}>
        {q.trackedDo(owed)}
        <KeyHint keys="Enter" className={ON_PRIMARY} />
      </Button>
      {category && (
        <Dialog open={asking} onOpenChange={setAsking}>
          <DialogContent className="max-w-md p-7" initialFocus={onlyThis}>
            <DialogTitle>{s.match.askAll(item.description)}</DialogTitle>
            <DialogDescription className="mt-2 leading-relaxed text-pretty">{s.match.askAllBody(category.name, item.alike)}</DialogDescription>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => setAsking(false)}>
                {s.shared.cancel}
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => answer(category, true)}>
                {s.match.answerAll(item.alike)}
              </Button>
              <Button
                ref={onlyThis}
                disabled={busy}
                // The Enter that opened this, still held, is not the answer.
                onKeyDown={(e) => e.repeat && e.preventDefault()}
                onClick={() => answer(category, false)}
              >
                {s.match.answerOne}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Choice>
  );
}

/** Why it is asked, with one small example. */
function WhyItMatters() {
  const w = q.why;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          />
        }
      >
        <CircleHelp className="size-3.5" />
        {w.button}
      </TooltipTrigger>
      <TooltipContent side="bottom" align="end" className="max-w-sm px-4 py-3">
        <p>{w.story}</p>
        <ul className="mt-2 space-y-1.5">
          {w.cases.map((c) => (
            <li key={c.how}>
              <span className="font-semibold">{c.how}</span> {c.what}
            </li>
          ))}
        </ul>
        <p className="mt-2 font-semibold">{w.end}</p>
      </TooltipContent>
    </Tooltip>
  );
}
