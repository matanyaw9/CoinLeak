// One transaction line: category bubble, bank text, chips, category picker,
// account and amount. Rows that do not count are muted with a reason chip;
// ignored rows are greyed with the amount struck through. Rows with a
// question for the user (card bill, gone) carry a strip below. The left
// gutter selects; right click or "..." opens the row menu. Spec 17: the
// category chip filters and explains itself (category-cell.tsx). Spec 20:
// the note under the description and its button, cash rows and withdrawals
// moved into the cash wallet. Spec 31: Shift+click and Ctrl+click on the row.
// Spec 36: the gutter box is the row's one Tab stop in the list; arrow keys
// move between rows (lib/roving.ts), Space selects, the menu key opens the menu.
// Spec 55: a small "paid with" chip under the account chip (Bit, PayBox...).
// Spec 59: a dropped row the user counts anyway looks like any row, plus a chip.
// A year can list hundreds of these, so a row is redrawn only when one of its props
// changes (`memo`): pass plain values and the one `on` object, never a new function.

import { memo, useState } from "react";
import { CalendarDays, ArrowLeftRight, Check, CircleDashed, Clock, EyeOff, StickyNote, Users, Wallet, WandSparkles } from "lucide-react";
import type { Account, Category, SharedPart, TransactionRow as Row } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { type CategoryIndex } from "@/lib/categories";
import { awaitingShekels, formatDayShort, formatForeign, ils } from "@/lib/format";
import { isGone, isPossibleCardBill, type InternalChoice } from "@/lib/review";
import { ruleChipId } from "@/lib/review-rows";
import { useRules } from "@/lib/hooks";
import { isMac, isMenuKey } from "@/lib/shortcuts";
import type { RovingItem } from "@/lib/roving";
import { Hint } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useRuleEditor } from "@/components/rules/rule-editor-provider";
import { Money } from "@/components/common/money";
import { AccountChip, CategoryBubble, IconBubble, lastDigits } from "@/components/common/chips";
import { CategoryCell } from "./category-cell";
import { CardBillPrompt, GonePrompt, InternalMenu } from "./review-prompt";
import { NoteButton } from "./note-editor";
import { RowContextMenu, RowMenuButton, type RowMenuModel } from "./row-menu";
import { rowClickKind } from "./selection";
import { PAID_WITH_ICON } from "./row-menu-entries";

/** Parts of a row that keep their own click: the box, chips, pickers, the note and menu buttons. */
const ROW_CONTROLS = 'button, a, input, textarea, select, label, [role="button"], [role="checkbox"], [role="combobox"]';

/**
 * Spec 36: the look of the row keyboard focus is on (its gutter box, the
 * row's Tab stop). A screenshot run's hidden window never has focus, so
 * `data-shot-focus` on the row shows the same look there. Trash rows too.
 */
export const ROW_FOCUS =
  "[&:is(:has([data-row-focus]:focus-visible),[data-shot-focus])]:bg-accent/50 [&:is(:has([data-row-focus]:focus-visible),[data-shot-focus])]:ring-2 [&:is(:has([data-row-focus]:focus-visible),[data-shot-focus])]:ring-ring/60 [&:is(:has([data-row-focus]:focus-visible),[data-shot-focus])]:ring-inset";

/** What a row can ask of the page. From `useHandlers`, so the same object on every render. */
export type RowHandlers = {
  toggle: (id: number, range: boolean) => void;
  category: (row: Row, category: Category | null) => void;
  /** spec 17: a click on the category chip shows only that category. */
  filterCategory: (categoryId: number) => void;
  /** spec 65: whether CoinLeak has the payment of this Splitwise expense. */
  tracked: (row: Row, tracked: boolean) => void;
  /** The row menu's entries, built when it opens. */
  menu: (row: Row) => RowMenuModel;
  noteOpen: (id: number, open: boolean) => void;
  answer: (row: Row, internal: InternalChoice) => void;
  remove: (row: Row) => void;
  keep: (row: Row) => void;
  /** spec 59: count a gone row anyway. */
  count: (row: Row) => void;
  /** spec 36: the list's arrow keys, for the row at this place. */
  roving: (place: number) => RovingItem;
};

export const TransactionRow = memo(function TransactionRow({
  row,
  account,
  paysCard,
  index,
  selected,
  reviewing,
  kept,
  busy,
  menuOpen,
  showDate,
  hintOpen,
  noteOpen,
  place,
  tabStop,
  on,
}: {
  row: Row;
  account: Account | undefined;
  /** The card a matched card bill pays, for its last 4 digits. */
  paysCard?: Account;
  index: CategoryIndex;
  selected: boolean;
  /** The Needs review view is showing, where gone rows ask delete or keep. */
  reviewing: boolean;
  /** The user chose to keep this gone row for now. */
  kept: boolean;
  /** A call for this row is on its way. */
  busy: boolean;
  /** Demo screenshots: open the "..." menu at once. */
  menuOpen?: boolean;
  /** spec 17: the list is not grouped by day, so the row says its date. */
  showDate?: boolean;
  /** Demo screenshots: show the category hover card at once. */
  hintOpen?: boolean;
  /** spec 20: the note box is open (from its button or the row menu). */
  noteOpen?: boolean;
  /** spec 36: which row of the list this is, and whether it is the list's one Tab stop. */
  place: number;
  tabStop: boolean;
  on: RowHandlers;
}) {
  // spec 36: null until the "..." menu is opened or closed; the demo flag opens it at first.
  const [menuState, setMenuState] = useState<boolean | null>(null);
  const menu = () => on.menu(row);
  const category = row.categoryId != null ? index.byId.get(row.categoryId) : undefined;
  const gone = isGone(row);
  const counted = row.flow !== "internal" && row.flow !== "excluded" && !gone;
  const moneyIn = row.amount > 0;
  // Spec 65: a payment matched to a shared expense shows what it counts as; the line below says the whole.
  const shownAmount = row.match?.kind === "expense" ? row.counted : row.amount;
  const askCardBill = isPossibleCardBill(row);
  const askGone = gone && reviewing && !kept;
  const abroad = awaitingShekels(row);
  const ignored = row.flow === "excluded";
  const chipRule = ruleChipId(row);

  // spec 31: Shift+click and Ctrl+click (Cmd on a Mac) on the row itself select,
  // except on its buttons, links and pickers, or inside a picker opened from it.
  const selectClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (!e.currentTarget.contains(target) || target.closest(ROW_CONTROLS)) return null;
    return rowClickKind(e, isMac());
  };

  // spec 36: the menu key or Shift+F10 anywhere in the row opens its "..." menu.
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isMenuKey(e) && e.currentTarget.contains(e.target as Node)) {
      e.preventDefault();
      setMenuState(true);
    } else on.roving(place).onKeyDown(e);
  };

  return (
    <RowContextMenu menu={menu}>
      <div
        data-row-id={row.id}
        onMouseDown={(e) => {
          if (selectClick(e) === "range") e.preventDefault();
        }}
        onClick={(e) => {
          const kind = selectClick(e);
          if (kind) on.toggle(row.id, kind === "range");
        }}
        onFocus={() => on.roving(place).onFocus()}
        onBlur={(e) => on.roving(place).onBlur(e)}
        onKeyDown={onKeyDown}
        className={cn(
          "group relative border-t border-border/70 transition-colors hover:bg-accent/35",
          selected && "bg-primary/[0.07] hover:bg-primary/10",
          ROW_FOCUS,
        )}
      >
        <div className="flex h-16 items-center gap-4 pe-3">
          {/* The whole gutter selects (shift for a range). The bubble turns into
              a checkbox on hover, and stays one while selecting. Spec 36: it
              is the row's Tab stop, and Space on it selects. The scroll
              margins keep a row reached by arrow keys clear of the sticky
              header and the bulk bar. */}
          <button
            ref={(el) => on.roving(place).ref(el)}
            tabIndex={tabStop ? 0 : -1}
            data-row-focus=""
            type="button"
            role="checkbox"
            aria-checked={selected}
            aria-label={s.transactions.select}
            onMouseDown={(e) => e.shiftKey && e.preventDefault()}
            onClick={(e) => on.toggle(row.id, e.shiftKey)}
            className="group/gutter relative flex h-16 w-[62px] shrink-0 scroll-mt-40 scroll-mb-24 items-center ps-6 outline-none select-none"
          >
            <span
              className={cn(
                "block transition-opacity",
                selected ? "opacity-0" : "group-hover:opacity-0 group-has-focus-visible:opacity-0 group-data-[selecting]/list:opacity-0",
              )}
            >
              {counted ? (
                <CategoryBubble category={category} size={38} />
              ) : (
                <IconBubble
                  icon={gone ? CircleDashed : row.movedToCash ? Wallet : row.flow === "internal" ? ArrowLeftRight : EyeOff}
                  size={38}
                  className={cn(ignored && "opacity-60")}
                />
              )}
            </span>
            <span
              className={cn(
                "absolute start-6 top-1/2 flex size-[38px] -translate-y-1/2 items-center justify-center transition-opacity",
                selected
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100 group-data-[selecting]/list:opacity-100",
              )}
            >
              <span
                className={cn(
                  "flex size-5 items-center justify-center rounded-[6px] border-[1.5px] transition-colors group-focus-visible/gutter:ring-2 group-focus-visible/gutter:ring-ring/50",
                  selected
                    ? "border-foreground bg-foreground text-background"
                    : "border-foreground/30 bg-card group-hover/gutter:border-foreground/60",
                )}
              >
                {selected && <Check className="size-3.5" strokeWidth={3} />}
              </span>
            </span>
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <span
                dir="auto"
                className={cn("truncate text-[15px] font-medium", !counted && "text-muted-foreground", ignored && "text-muted-foreground/80")}
              >
                {row.description}
              </span>
              {/* A counted dropped row is stored as pending, but nothing is pending any more. */}
              {row.status === "pending" && !row.dropped && (
                <Hint label={s.transactions.pendingHint}>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-status-heads-up/14 px-2 py-0.5 text-[11px] font-medium text-foreground/75">
                    <Clock className="size-3 text-status-heads-up" strokeWidth={2.25} />
                    {s.transactions.pending}
                  </span>
                </Hint>
              )}
              {gone && (
                <Hint label={row.shared ? s.shared.goneHint : s.review.goneHint}>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    <CircleDashed className="size-3" strokeWidth={2.25} />
                    {row.shared ? s.shared.goneChip : s.review.goneChip}
                  </span>
                </Hint>
              )}
              {row.dropped && !gone && (
                <Hint label={s.review.droppedHint}>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    <CircleDashed className="size-3" strokeWidth={2.25} />
                    {s.review.droppedChip}
                  </span>
                </Hint>
              )}
              {row.installment && (
                <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground tabular-nums">
                  {s.transactions.installment(row.installment.number, row.installment.total)}
                </span>
              )}
              {row.originalDate !== null && (
                <Hint label={s.moveDate.chipHint}>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    <CalendarDays className="size-3" strokeWidth={2.25} />
                    {s.moveDate.chip(formatDayShort(row.originalDate))}
                  </span>
                </Hint>
              )}
              {chipRule !== null && <RuleChip ruleId={chipRule} />}
            </div>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              {showDate && (
                <>
                  <span className="shrink-0 tabular-nums">{formatDayShort(row.date)}</span>
                  {(row.note || row.memo || (row.originalAmount != null && row.originalCurrency && !abroad)) && <span>·</span>}
                </>
              )}
              {row.note && (
                <>
                  <span className="flex min-w-0 shrink items-center gap-1 text-foreground/65">
                    <StickyNote className="size-3 shrink-0" strokeWidth={2} />
                    <span dir="auto" className="truncate">
                      {row.note}
                    </span>
                  </span>
                  {(row.memo || (row.originalAmount != null && row.originalCurrency && !abroad)) && <span>·</span>}
                </>
              )}
              {row.shared?.kind === "expense" && (
                <span className="flex min-w-0 items-center gap-1 whitespace-nowrap">
                  {(showDate || row.note) && <span>·</span>}
                  <WhoButton shared={row.shared} />
                </span>
              )}
              {row.shared?.tracked != null && !gone && (
                <TrackedSwitch on={row.shared.tracked} onChange={(tracked) => on.tracked(row, tracked)} />
              )}
              {row.match && (
                <Hint label={s.shared.matchedHint(row.match.group, formatDayShort(row.match.date))}>
                  <span className="flex min-w-0 shrink items-center gap-1 text-foreground/65">
                    {(showDate || row.note) && <span>·</span>}
                    <Users className="size-3 shrink-0" strokeWidth={2} />
                    <span dir="auto" className="truncate">
                      {row.match.kind === "payment" ? s.shared.matchedSettleUp(row.match.group) : row.match.description}
                    </span>
                    {row.memo && <span>·</span>}
                  </span>
                </Hint>
              )}
              {row.memo && (
                <span dir="auto" className="truncate">
                  {row.memo}
                </span>
              )}
              {!row.shared && row.originalAmount != null && row.originalCurrency && !abroad && (
                <>
                  {row.memo && <span>·</span>}
                  <span className="shrink-0">{s.transactions.foreign(formatForeign(row.originalAmount, row.originalCurrency))}</span>
                </>
              )}
            </div>
          </div>

          <div className="w-36 shrink-0 xl:w-44">
            {row.flow === "internal" && (row.shared || row.match) ? (
              <Hint label={notCounted(row).hint}>
                <span className="block truncate px-3 text-sm text-muted-foreground">{notCounted(row).label}</span>
              </Hint>
            ) : row.flow === "internal" ? (
              <InternalMenu row={row} paysCard={paysCard} busy={busy} onAnswer={(internal) => on.answer(row, internal)} />
            ) : gone ? (
              <span className="block truncate px-3 text-sm text-muted-foreground">{s.review.goneColumn}</span>
            ) : (
              <CategoryCell
                row={row}
                category={category}
                index={index}
                onCategory={(c) => on.category(row, c)}
                onFilter={on.filterCategory}
                hintOpen={hintOpen}
              />
            )}
          </div>

          <div className="hidden w-32 shrink-0 flex-col items-start gap-1 lg:flex">
            {row.shared ? <SharedChip group={row.shared.group} /> : row.source === "manual" ? <CashChip /> : <AccountChip account={account} />}
            {showsPaidWith(row) && <PaidWithChip row={row} />}
          </div>

          <div className="flex w-28 shrink-0 flex-col items-end justify-center gap-1 xl:w-36">
            {abroad ? (
              <>
                <span className="num text-[17px] leading-none whitespace-nowrap text-foreground" dir="ltr">
                  {row.originalAmount > 0 && "+"}
                  {formatForeign(row.originalAmount, row.originalCurrency)}
                </span>
                <Hint label={row.shared ? s.shared.needsRateHint : s.transactions.awaitingShekelsHint} side="left">
                  <span className="text-end text-[11px] leading-tight text-balance text-muted-foreground">
                    {row.shared ? s.shared.needsRate : s.transactions.awaitingShekels}
                  </span>
                </Hint>
              </>
            ) : (
              <>
                <Money
                  amount={Math.abs(shownAmount)}
                  // Between my pockets is not counted as income or spending: no "+" for it (owner, 2026-12-06).
                  sign={moneyIn && row.flow !== "transfer"}
                  className={cn(
                    "text-[17px] leading-none",
                    !counted
                      ? "text-muted-foreground/70"
                      : row.flow === "transfer"
                        ? "text-kind-transfer opacity-75"
                        : moneyIn
                          ? "text-status-on-track"
                          : "text-foreground",
                    ignored && "line-through decoration-muted-foreground/60 decoration-1",
                  )}
                />
                <Reason row={row} paysCard={paysCard} />
              </>
            )}
          </div>

          <NoteButton row={row} open={noteOpen ?? false} onOpenChange={(open) => on.noteOpen(row.id, open)} />
          <RowMenuButton menu={menu} open={menuState ?? Boolean(menuOpen)} onOpenChange={setMenuState} />
        </div>

        {(askCardBill || askGone) && (
          <div className="ps-[78px] pe-6 pb-3">
            {askCardBill ? (
              <CardBillPrompt row={row} paysCard={paysCard} busy={busy} onAnswer={(internal) => on.answer(row, internal)} />
            ) : (
              <GonePrompt
                title={row.shared ? s.shared.goneTitle : s.review.goneTitle}
                busy={busy}
                onCount={() => on.count(row)}
                onDelete={() => on.remove(row)}
                onKeep={() => on.keep(row)}
              />
            )}
          </div>
        )}
      </div>
    </RowContextMenu>
  );
});

/** The rule that sorted this row; a click opens it in the editor. */
function RuleChip({ ruleId }: { ruleId: number }) {
  const rules = useRules();
  const { openEditor } = useRuleEditor();
  const rule = rules.data?.find((r) => r.id === ruleId);
  return (
    <Hint label={rule ? s.rules.chip.hint(rule.name) : s.rules.chip.unknown}>
      <button
        type="button"
        disabled={!rule}
        onClick={() => rule && openEditor({ rule })}
        className="inline-flex max-w-40 shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-foreground/75 transition-colors outline-none hover:bg-primary/18 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <WandSparkles className="size-3 shrink-0 text-primary" strokeWidth={2.25} />
        <span dir="auto" className="truncate">
          {rule?.name ?? s.rules.chip.fallback}
        </span>
      </button>
    </Hint>
  );
}

/** Spec 65: why a Splitwise row, or the bank line of a settle-up, counts as nothing. */
function notCounted(row: Row): { label: string; hint: string } {
  if (row.match) return { label: s.shared.isPayback, hint: s.shared.settleUpHint };
  if (row.shared?.kind === "payment") return { label: s.shared.settleUp, hint: s.shared.settleUpHint };
  return { label: s.shared.old, hint: s.shared.oldHint };
}

/** Spec 65: the user's part of the expense, in its own currency. */
function sharedPart({ net, cost, currency, paid, share, who }: NonNullable<Row["shared"]>): string {
  if (net > 0 && (paid === null || share === null)) return s.shared.severalPaid(formatForeign(cost, currency));
  if (paid !== null && share !== null && net > 0) return s.shared.paidPart(formatForeign(paid, currency), formatForeign(share, currency));
  const [mine, whole] = [formatForeign(-net, currency), formatForeign(cost, currency)];
  if (who === null) return s.shared.share(mine, whole);
  const payer = who.paid.length === 1 ? who.paid[0]?.name : null;
  if (!payer) return s.shared.othersPaid(whole, mine);
  // Splitwise has full names; the line has room for the first.
  const name = `\u2068${payer.split(" ")[0] ?? payer}\u2069`;
  return -net === cost ? s.shared.otherPaidAllYours(name, whole) : s.shared.otherPaid(name, whole, mine);
}

/** Spec 65: the line above; pointing at it or pressing it shows everyone who paid and everyone it was for. */
function WhoButton({ shared }: { shared: NonNullable<Row["shared"]> }) {
  const text = sharedPart(shared);
  if (shared.who === null) return text;
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={250}
        className="min-w-0 truncate rounded-sm underline decoration-muted-foreground/50 decoration-dotted underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:text-foreground"
      >
        {text}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 space-y-2.5 text-sm">
        <Parts title={s.shared.whoPaid} parts={shared.who.paid} currency={shared.currency} />
        <Parts title={s.shared.whoFor} parts={shared.who.shares} currency={shared.currency} />
      </PopoverContent>
    </Popover>
  );
}

function Parts({ title, parts, currency }: { title: string; parts: SharedPart[]; currency: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{title}</p>
      <ul className="mt-0.5 space-y-0.5">
        {parts.map((p, i) => (
          <li key={i} className="flex items-baseline justify-between gap-3">
            <bdi className={cn("min-w-0 truncate", p.name === null && "font-medium")}>{p.name ?? s.shared.you}</bdi>
            {p.amount === null ? (
              <span className="shrink-0 text-xs text-muted-foreground">{s.shared.partUnknown}</span>
            ) : (
              <span className="num shrink-0" dir="ltr">
                {formatForeign(p.amount, currency)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Spec 65: "Payment tracked by CoinLeak", on the row of an expense the user paid. */
function TrackedSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const why = s.shared.trackedWhy;
  return (
    <Hint
      label={
        <span className="block max-w-72 space-y-1 text-pretty">
          <span className="block font-medium">{s.shared.tracked}</span>
          <span className="block">{why.story}</span>
          <span className="block">{why.on}</span>
          <span className="block">{why.off}</span>
        </span>
      }
    >
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={s.shared.tracked}
        onClick={() => onChange(!on)}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-1.5 py-0.5 text-foreground/75 transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <span className={cn("flex h-3 w-5 items-center rounded-full p-0.5 transition-colors", on ? "justify-end bg-primary" : "justify-start bg-foreground/25")}>
          <span className="size-2 rounded-full bg-background" />
        </span>
        <span aria-hidden className="2xl:hidden">
          {s.shared.trackedShort}
        </span>
        <span aria-hidden className="hidden 2xl:inline">
          {s.shared.tracked}
        </span>
      </button>
    </Hint>
  );
}

/** Spec 65: in the account column for rows of a Splitwise group. */
function SharedChip({ group }: { group: string }) {
  return (
    <span
      title={`Splitwise · ${group}`}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-secondary/70 py-0.5 ps-1 pe-2 text-xs text-secondary-foreground/80"
    >
      <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
        <Users className="size-2.5" strokeWidth={2.5} />
      </span>
      <span dir="auto" className="truncate">
        {group}
      </span>
    </span>
  );
}

/** spec 20: in the account column for rows typed into the cash wallet. */
function CashChip() {
  return (
    <span
      title={s.cash.chipTitle}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-secondary/70 py-0.5 ps-1 pe-2 text-xs text-secondary-foreground/80"
    >
      <span className="flex size-4 items-center justify-center rounded-full bg-status-on-track/20 text-status-on-track">
        <Wallet className="size-2.5" strokeWidth={2.5} />
      </span>
      <span className="truncate">{s.cash.chip}</span>
    </span>
  );
}

function Reason({ row, paysCard }: { row: Row; paysCard?: Account }) {
  const r = s.transactions.reason;
  if (row.movedToCash) return <ReasonChip label={s.cash.movedChip} hint={s.cash.movedHint} />;
  // The category column already says why.
  if (row.flow === "internal" && (row.shared || row.match)) return null;
  if (row.flow === "internal") {
    const label = paysCard ? r.paysCard(s.providers[paysCard.provider].short, lastDigits(paysCard)) : r.internal;
    return <ReasonChip label={label} hint={r.internalHint} />;
  }
  if (row.match?.kind === "expense" && row.flow !== "excluded") {
    return <span className="text-end text-[11px] leading-tight text-muted-foreground">{s.shared.shareOf(ils(Math.abs(row.amount)))}</span>;
  }
  if (row.flow === "excluded") return <ReasonChip label={r.excluded} hint={r.excludedHint} />;
  if (isPossibleCardBill(row)) {
    const label = paysCard ? r.possibleCardBillFor(s.providers[paysCard.provider].short, lastDigits(paysCard)) : r.possibleCardBill;
    return <ReasonChip label={label} hint={r.possibleCardBillHint} warn />;
  }
  if (row.shared?.tracked === false && row.shared.share === null) return <ReasonChip label={s.shared.noShare} hint={s.shared.noShareHint} />;
  if (row.flow === "refund" && row.shared) return <span className="text-[11px] text-status-on-track">{s.shared.less}</span>;
  if (row.flow === "refund") return <span className="text-[11px] text-status-on-track">{r.refund}</span>;
  return null;
}

function ReasonChip({ label, hint, warn }: { label: string; hint: string; warn?: boolean }) {
  return (
    <Hint label={hint} side="left">
      <span
        className={cn(
          "rounded-full px-2 py-px text-[11px] leading-4 font-medium",
          warn ? "bg-status-heads-up/16 text-foreground/80" : "bg-secondary text-muted-foreground",
        )}
      >
        {label}
      </span>
    </Hint>
  );
}

/** Spec 55: Cash on a cash-wallet row is not shown again; the account chip already says Cash. */
export function showsPaidWith(row: Row): boolean {
  return row.paidWith != null && !(row.paidWith === "cash" && row.source === "manual");
}

/** Spec 55: how it was paid. A guess from the bank's text says so in its hint. */
function PaidWithChip({ row }: { row: Row }) {
  if (row.paidWith == null) return null;
  const Icon = PAID_WITH_ICON[row.paidWith];
  const label = s.paidWith.label[row.paidWith];
  return (
    <Hint label={row.paidWithSource === "auto" ? `${s.paidWith.chip(label)}. ${s.paidWith.guessed}` : `${s.paidWith.chip(label)}. ${s.paidWith.chosen}.`}>
      <span
        data-paid-with={row.paidWith}
        className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-background py-0.5 ps-1 pe-2 text-xs text-foreground/80"
      >
        <span className="flex size-4 items-center justify-center rounded-full bg-secondary text-muted-foreground">
          <Icon className="size-2.5" strokeWidth={2.5} />
        </span>
        <span className="truncate">{label}</span>
      </span>
    </Hint>
  );
}
