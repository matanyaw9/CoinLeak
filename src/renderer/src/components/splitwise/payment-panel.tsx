// The right side of the Match Splitwise screen (spec 65): the payments the chosen
// expense can be, those matched to another one included, and the answers. In the
// list, arrow keys choose, Enter matches, Left goes back, and Tab reaches the
// line's category and Show in Transactions.

import { Banknote, ChevronDown, ListChecks, SquareArrowOutUpRight } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { PAYMENT_SORTS, type Account, type PaymentSort, type SharedItem, type SharedPayment } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { formatDateNumeric, formatForeign, ils } from "@/lib/format";
import { useRoving } from "@/lib/roving";
import { useDebounced } from "@/lib/use-debounced";
import { useCategories } from "@/lib/hooks";
import { indexCategories, pathOf, type CategoryIndex } from "@/lib/categories";
import { AccountChip, CategoryBubble } from "@/components/common/chips";
import { Money } from "@/components/common/money";
import { Button } from "@/components/ui/button";
import { useSharedCandidates } from "./match-actions";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { CategoryPicker } from "@/components/transactions/category-picker";
import { useCategorize } from "@/components/transactions/use-categorize";
import { CategoryFilter } from "@/components/transactions/column-filters";
import { FilterPopup } from "@/components/transactions/filter-popup";
import { Hint } from "@/components/ui/tooltip";
import { ListTools, PaneTitle } from "./list-tools";
import { firstChoice, notForMe } from "./match-view";

export function PaymentPanel({
  item,
  accountById,
  busy,
  sort,
  onSort,
  onMatch,
  onUnmatch,
  onOwn,
  onCash,
  onLoaded,
  onShow,
  onBack,
}: {
  item: SharedItem;
  accountById: Map<number, Account>;
  busy: boolean;
  /** Kept by the page, so it stays from one expense to the next. */
  sort: PaymentSort;
  onSort: (sort: PaymentSort) => void;
  onMatch: (bankId: number) => void;
  onUnmatch: () => void;
  onOwn: (own: boolean) => void;
  onCash: () => void;
  /** The payments are on screen. */
  onLoaded: () => void;
  /** Opens Transactions on this payment. */
  onShow: (payment: SharedPayment) => void;
  onBack: () => void;
}) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const search = useDebounced(text.trim(), 200);
  const [categoryIds, setCategoryIds] = useState<(number | null)[]>([]);
  const query = useSharedCandidates(item.id, { search, categoryIds, sort });
  const categories = useCategories().data;
  const index = useMemo(() => indexCategories(categories ?? []), [categories]);
  const [showTaken, setShowTaken] = useState(false);
  const found = query.data ?? [];
  const taken = found.filter((c) => c.matchedTo !== null && c.matchedTo.id !== item.id);
  const candidates = showTaken ? found : found.filter((c) => !taken.includes(c));
  const chosenId = candidates.some((c) => c.id === picked) ? picked : firstChoice(item, candidates);
  const chosen = candidates.find((c) => c.id === chosenId);
  const already = chosen !== undefined && chosen.matchedTo?.id === item.id;
  const start = Math.max(0, candidates.findIndex((c) => c.id === chosenId));
  const { list, item: roving, guard } = useRoving(candidates.map((c) => c.id), { start });
  const { categorize } = useCategorize();
  const loaded = query.isSuccess;
  const tellLoaded = useEffectEvent(onLoaded);
  useEffect(() => {
    if (loaded) tellLoaded();
  }, [loaded]);
  const match = (c: SharedPayment) => {
    if (!busy && c.matchedTo?.id !== item.id) onMatch(c.id);
  };

  return (
    <>
      <div className="border-b border-border px-5 py-4">
        <PaneTitle icon={ListChecks} label={s.match.inCoinLeak} title={s.match.payments}>
          {s.match.matchesFor}
        </PaneTitle>
        <div className="mt-3">
          <ListTools search={text} onSearch={setText} placeholder={s.match.search} sorts={PAYMENT_SORTS} sort={sort} onSort={onSort} filter={<ByCategory index={index} value={categoryIds} onChange={setCategoryIds} />} />
        </div>
      </div>

      <span {...guard("before")} />
      <div ref={list} role="listbox" aria-label={s.match.payments} data-match-payments="" className="min-h-0 flex-1 overflow-y-auto p-2">
        {candidates.map((c, i) => {
          const keys = roving(i);
          const on = c.id === chosenId;
          const account = accountById.get(c.accountId);
          return (
            <div
              key={c.id}
              role="option"
              aria-selected={on}
              {...keys}
              onKeyDown={(e) => {
                // Keys on the category or the arrow button are theirs.
                if (e.target !== e.currentTarget) keys.onKeyDown(e);
                else if (e.key === "Enter") {
                  e.preventDefault();
                  match(c);
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  onBack();
                } else keys.onKeyDown(e);
              }}
              onClick={() => setPicked(c.id)}
              onFocus={() => {
                keys.onFocus();
                setPicked(c.id);
              }}
              className={cn(
                "flex w-full cursor-default items-center gap-3 rounded-xl px-3 py-2.5 text-start transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
                on && "bg-primary/10 hover:bg-primary/12",
              )}
            >
              <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-full border-[1.5px]", on ? "border-primary" : "border-foreground/30")}>
                {on && <span className="size-2 rounded-full bg-primary" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  <bdi>{c.description}</bdi>
                </span>
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="shrink-0 tabular-nums">{formatDateNumeric(c.date)}</span>
                  <PaymentNote item={item} payment={c} />
                </span>
                <span className="mt-1 flex min-w-0 items-center gap-1">
                  <CategoryPicker
                    index={index}
                    value={c.categoryId}
                    preferKind={c.amount > 0 ? "income" : "expense"}
                    onSelect={(category) => categorize([c.id], category, c)}
                    triggerClassName={cn(
                      "flex h-6 min-w-0 items-center gap-1.5 rounded-full px-2 text-xs text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
                      c.categoryId === null ? "border border-dashed border-status-heads-up/60 bg-status-heads-up/8 text-foreground/80" : "-ms-1 ps-1",
                    )}
                  >
                    <CategoryName id={c.categoryId} index={index} />
                    <ChevronDown className="size-3 shrink-0" />
                  </CategoryPicker>
                  <Hint label={s.match.show}>
                    <Button variant="ghost" size="icon-xs" aria-label={s.match.show} onClick={() => onShow(c)}>
                      <SquareArrowOutUpRight />
                    </Button>
                  </Hint>
                </span>
              </span>
              <span className="hidden shrink-0 xl:block">
                {account ? <AccountChip account={account} /> : <span className="text-xs text-muted-foreground">{s.cash.chip}</span>}
              </span>
              <span className="w-24 shrink-0 text-end">
                <Money amount={Math.abs(c.amount)} sign={c.amount > 0} className="text-[15px]" />
                {c.originalAmount !== null && c.originalCurrency && (
                  <span className="num block text-[11px] text-muted-foreground" dir="ltr">
                    {formatForeign(c.originalAmount, c.originalCurrency)}
                  </span>
                )}
              </span>
            </div>
          );
        })}
        {query.isSuccess && candidates.length === 0 && (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">{search || categoryIds.length > 0 ? s.match.nothingFound : s.match.nothingNear}</p>
        )}
        {query.isError && <p className="px-3 py-6 text-center text-sm text-muted-foreground">{s.match.failed}</p>}
      </div>
      <span {...guard("after")} />

      {taken.length > 0 && (
        <p className="flex items-center justify-between gap-3 border-t border-border px-5 py-1.5 text-xs text-muted-foreground">
          {!showTaken && s.match.hiddenTaken(taken.length, taken.some((c) => c.exact))}
          <Button variant="ghost" size="xs" className="ms-auto" onClick={() => setShowTaken(!showTaken)}>
            {showTaken ? s.match.hideTaken : s.match.showTaken}
          </Button>
        </p>
      )}

      <div className="flex items-center gap-2 border-t border-border px-5 py-3">
        {item.state === "out" ? (
          <Button variant="ghost" disabled={busy} onClick={() => onOwn(false)}>
            {s.match.askAgain}
          </Button>
        ) : item.state === "matched" ? (
          <Button variant="ghost" disabled={busy} onClick={onUnmatch}>
            {s.match.unmatch}
          </Button>
        ) : (
          <>
            <span className="text-xs text-muted-foreground">{s.match.noMatch}</span>
            {item.cash !== null && (
              <Hint label={s.match.addCashHint(ils(Math.abs(item.cash)), formatDateNumeric(item.date), item.share === null ? null : formatForeign(item.share, item.currency))}>
                <Button variant="outline" disabled={busy} onClick={onCash}>
                  <Banknote />
                  {s.match.addCash}
                </Button>
              </Hint>
            )}
            <Hint label={outHint(item)}>
              <Button variant="ghost" className="px-2.5" disabled={busy} onClick={() => onOwn(true)}>
                {s.match.out}
              </Button>
            </Hint>
          </>
        )}
        <span className="min-w-0 flex-1 text-xs text-pretty text-muted-foreground">{item.state === "matched" && s.match.unmatchHint}</span>
        <Button disabled={busy || !chosen || already} onClick={() => chosen && match(chosen)}>
          {already ? s.match.tab.matched : chosen?.matchedTo ? s.match.move : s.match.match}
        </Button>
      </div>
    </>
  );
}

/** The Transactions page's category list, on a button that says what is ticked. */
function ByCategory({ index, value, onChange }: { index: CategoryIndex; value: (number | null)[]; onChange: (ids: (number | null)[]) => void }) {
  const [first] = value;
  const name = first === undefined ? s.match.allCategories : first === null ? s.common.uncategorized : index.byId.get(first)?.name;
  return (
    <Popover>
      <PopoverTrigger
        className={cn(
          "flex h-9 max-w-40 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-popover px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          value.length > 0 && "border-primary/50 bg-primary/10",
        )}
      >
        <span className="truncate">{value.length > 1 ? s.match.categoriesOn(value.length) : name}</span>
        <ChevronDown className="size-3.5 shrink-0" />
      </PopoverTrigger>
      <FilterPopup align="end" className="w-72">
        {value.length > 0 && (
          <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => onChange([])}>
            {s.match.everyCategory}
          </Button>
        )}
        <CategoryFilter value={value} onChange={onChange} index={index} />
      </FilterPopup>
    </Popover>
  );
}

function CategoryName({ id, index }: { id: number | null; index: CategoryIndex }) {
  const category = id === null ? undefined : index.byId.get(id);
  return (
    <>
      {category && <CategoryBubble category={category} size={18} />}
      <span className="truncate" title={category && pathOf(index, category)}>{category ? category.name : s.transactions.chooseCategory}</span>
    </>
  );
}

function outHint(item: SharedItem): string {
  if (item.kind === "payment") return s.match.outHintSettleUp;
  if (notForMe(item)) return s.match.outHintNone;
  return item.share === null ? s.match.outHintUnknown : s.match.outHint(formatForeign(item.share, item.currency));
}

/** Why this one: what it is matched to, else that it is suggested or how far its amount is. */
function PaymentNote({ item, payment }: { item: SharedItem; payment: SharedPayment }) {
  const chip = "truncate rounded-full px-2 py-px text-[11px] font-medium";
  if (payment.matchedTo?.id === item.id) return <span className={cn(chip, "bg-status-on-track/15 text-foreground/80")}>{s.match.itsPayment}</span>;
  if (payment.matchedTo) {
    return (
      <span dir="auto" className={cn(chip, "bg-status-heads-up/16 text-foreground/80")}>
        {s.match.takenBy(payment.matchedTo.description)}
      </span>
    );
  }
  if (item.state === "open" && item.payment?.id === payment.id) return <span className={cn(chip, "bg-primary/12 text-foreground/80")}>{s.match.suggested}</span>;
  if (payment.exact) return <span className={cn(chip, "bg-secondary")}>{s.match.sameAmount}</span>;
  if (item.currency !== "ILS" || item.money === null) return null;
  return <span className="truncate">{s.match.apart(ils(Math.abs(Math.abs(payment.amount) - Math.abs(item.money))))}</span>;
}
