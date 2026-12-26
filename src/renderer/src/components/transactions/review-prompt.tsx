// The questions a row can ask: "is this a card bill?" and "the bank dropped
// this, count, delete or keep?" as a soft strip under the row, plus the quiet menu
// on card bills that are not counted. Spec 61: the card bill strip says why the
// line did not pair and asks which card when several can be the one.

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CircleDashed, CircleHelp, type LucideIcon } from "lucide-react";
import type { Account, TransactionRow } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { showFailure } from "@/lib/failure";
import { useAccounts } from "@/lib/hooks";
import { refreshLedger } from "@/lib/query-keys";
import { useRoving } from "@/lib/roving";
import { cardBillActions, cardBillWhy, markCardBill, type InternalChoice } from "@/lib/review";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { lastDigits } from "@/components/common/chips";

/** The card a bank line pays, in words: "Cal" and "7390". */
function cardWords(card: Account): [string, string] {
  return [s.providers[card.provider].short, lastDigits(card)];
}

function Strip({
  icon: Icon,
  tone,
  title,
  body,
  children,
}: {
  icon: LucideIcon;
  tone: "ask" | "calm";
  title: string;
  body: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-2xl py-2 ps-3.5 pe-2",
        tone === "ask" ? "bg-status-heads-up/10" : "bg-secondary/70",
      )}
    >
      <Icon
        className={cn("size-4 shrink-0", tone === "ask" ? "text-status-heads-up" : "text-muted-foreground")}
        strokeWidth={2}
      />
      {/* Wraps rather than cuts: the card bill's reason is the whole point (spec 61). */}
      <p className="min-w-0 flex-1 text-[13px] leading-snug text-pretty">
        <span className="font-medium">{title}</span> <span className="text-muted-foreground">{body}</span>
      </p>
      <div className="flex shrink-0 items-center gap-1.5">{children}</div>
    </div>
  );
}

const pill = "h-8 rounded-full px-3.5 text-[13px] font-medium";

const cardName = (card: Account): string => s.review.cardName(...cardWords(card));

/** Names the one likely card, else the company of the cards it can pay (spec 61). */
function cardBillTitle(paysCard: Account | undefined, candidates: Account[]): string {
  if (paysCard) return s.review.cardBillTitleFor(...cardWords(paysCard));
  const companies = new Set(candidates.map((c) => s.providers[c.provider].short));
  const [company] = companies;
  return companies.size === 1 && company ? s.review.cardBillTitleCompany(company) : s.review.cardBillTitle;
}

/**
 * "Is this a card bill?", why it did not pair on its own, and the two
 * answers. "This pays a card I track" names the card: the only one it can
 * be, else the one picked from a list (spec 61).
 */
export function CardBillPrompt({
  row,
  paysCard,
  busy,
  onAnswer,
}: {
  row: TransactionRow;
  // The card it most likely pays, when only one fits.
  paysCard?: Account;
  busy: boolean;
  onAnswer: (internal: InternalChoice) => void;
}) {
  const accounts = useAccounts().data ?? [];
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const candidates = (row.cardCandidates ?? []).flatMap((id) => byId.get(id) ?? []);
  const why = cardBillWhy(row.cardBillReason, (id) => {
    const card = byId.get(id);
    return card && cardName(card);
  });
  const mark = useMarkCardBill(row);
  const waiting = busy || mark.isPending;

  return (
    <Strip icon={CircleHelp} tone="ask" title={cardBillTitle(paysCard, candidates)} body={why}>
      {cardBillActions(row).map((a) => {
        const [only] = candidates;
        if (a.internal === true && candidates.length > 1) {
          return <CardPicker key="pick" label={a.label} cards={candidates} disabled={waiting} onPick={mark.mutate} />;
        }
        // With no card it can be for, the line is only marked.
        const answer = a.internal === true && only ? () => mark.mutate(only.id) : () => onAnswer(a.internal);
        return (
          <Button key={String(a.internal)} variant="outline" size="sm" className={pill} disabled={waiting} onClick={answer}>
            {a.label}
          </Button>
        );
      })}
    </Strip>
  );
}

/** Marks the line with its card, with the same message and Undo as the other answers. */
function useMarkCardBill(row: TransactionRow) {
  const client = useQueryClient();
  const refresh = () => refreshLedger(client);
  const failed = (e: unknown) => showFailure(e, s.errors.failed.update);
  return useMutation({
    mutationFn: (accountId: number) => markCardBill(row, accountId),
    onSuccess: (undo) =>
      toast.success(s.review.answered.tracked, {
        description: s.review.answered.trackedBody,
        action: {
          label: s.review.undo,
          onClick: () => {
            undo()
              .then(() => toast(s.review.undone), failed)
              .finally(() => void refresh());
          },
        },
      }),
    onError: failed,
    onSettled: refresh,
  });
}

/** The button that opens the list of cards. Esc closes it; after a pick, focus returns to the row. */
function CardPicker({
  label,
  cards,
  disabled,
  onPick,
}: {
  label: string;
  cards: Account[];
  disabled: boolean;
  onPick: (accountId: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // Set by a pick: the strip is about to go, so focus moves to the row's own Tab stop.
  const picked = useRef(false);
  const rowStop = () =>
    trigger.current?.closest("[data-row-id]")?.querySelector<HTMLElement>("[data-row-focus]") ?? true;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        picked.current = false;
        setOpen(next);
      }}
    >
      <PopoverTrigger ref={trigger} disabled={disabled} render={<Button variant="outline" size="sm" className={pill} />}>
        {label}
      </PopoverTrigger>
      <PopoverContent className="w-60 p-0" finalFocus={() => (picked.current ? rowStop() : true)}>
        <p className="border-b border-border px-4 py-2.5 text-sm font-medium">{s.review.whichCard}</p>
        <CardList
          cards={cards}
          onPick={(accountId) => {
            picked.current = true;
            setOpen(false);
            onPick(accountId);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** The cards a line can pay, nearest first: one Tab stop, arrow keys move, Enter picks. */
export function CardList({ cards, onPick }: { cards: Account[]; onPick: (accountId: number) => void }) {
  const { list, item } = useRoving(cards.map((c) => c.id));
  return (
    <div ref={list} role="group" aria-label={s.review.whichCard} className="p-1.5">
      {cards.map((card, i) => (
        <button
          key={card.id}
          type="button"
          {...item(i)}
          onClick={() => onPick(card.id)}
          className="flex w-full rounded-lg px-2.5 py-2 text-start text-sm tabular-nums transition-colors outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {cardName(card)}
        </button>
      ))}
    </div>
  );
}

/** Spec 65: an expense the user paid on Splitwise, whose payment CoinLeak could not tell. */
export function SharedPaymentPrompt({
  shareKnown,
  busy,
  onChoose,
  onOwn,
}: {
  /** False when several people paid: then the share cannot count without the payment. */
  shareKnown: boolean;
  busy: boolean;
  onChoose: () => void;
  onOwn: () => void;
}) {
  return (
    <Strip icon={CircleHelp} tone="ask" title={s.shared.askTitle} body={s.shared.askBody}>
      <Button variant="outline" size="sm" className={pill} disabled={busy} onClick={onChoose}>
        {s.shared.choosePayment}
      </Button>
      {shareKnown && (
        <Button variant="outline" size="sm" className={pill} disabled={busy} title={s.shared.notHereHint} onClick={onOwn}>
          {s.shared.notHere}
        </Button>
      )}
    </Strip>
  );
}

export function GonePrompt({
  title,
  busy,
  onCount,
  onDelete,
  onKeep,
}: {
  /** What happened: the bank dropped it, or it left its Splitwise group (spec 65). */
  title: string;
  busy: boolean;
  /** spec 59: count it anyway. */
  onCount: () => void;
  onDelete: () => void;
  onKeep: () => void;
}) {
  return (
    <Strip icon={CircleDashed} tone="calm" title={title} body={s.review.goneBody}>
      <Button variant="outline" size="sm" className={pill} disabled={busy} onClick={onCount}>
        {s.rowMenu.countAnyway(1)}
      </Button>
      <Button variant="outline" size="sm" className={pill} disabled={busy} onClick={onDelete}>
        {s.review.delete}
      </Button>
      <Button variant="outline" size="sm" className={pill} disabled={busy} onClick={onKeep}>
        {s.review.keep}
      </Button>
    </Strip>
  );
}

/** "Counted on Cal ··7390" (or "on the card") in the category column, opening the two answers. */
export function InternalMenu({
  row,
  paysCard,
  busy,
  onAnswer,
}: {
  row: TransactionRow;
  // The tracked card this line pays, named in the column so it is clear why it is not counted.
  paysCard?: Account;
  busy: boolean;
  onAnswer: (internal: InternalChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  // spec 20: a cash withdrawal moved into the wallet says so, in its own words.
  const cash = row.movedToCash === true;
  const actions = cardBillActions(row).map((a) =>
    cash ? { ...a, hint: a.internal === false ? s.cash.countItHint : s.cash.letDecideHint } : a,
  );
  const r = s.transactions.reason;
  const card = !cash && paysCard ? cardWords(paysCard) : null;
  const column = cash ? s.cash.movedColumn : card ? r.internalColumnFor(...card) : r.internalColumn;
  const title = cash ? s.cash.movedTitle : card ? s.review.internalTitleFor(...card) : s.review.internalTitle;
  const hint = cash ? s.cash.movedHint : card ? r.internalHintFor(...card) : r.internalHint;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="inline-flex h-8 max-w-full items-center rounded-full px-3 text-sm text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50">
        <span className="truncate">{column}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <div className="px-4 pt-4 pb-3">
          <p className="text-sm font-medium">{title}</p>
          <p className="mt-1 text-xs leading-relaxed text-pretty text-muted-foreground">
            {hint}
          </p>
        </div>
        <div className="border-t border-border p-1.5">
          {actions.map((a) => (
            <button
              key={String(a.internal)}
              type="button"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                onAnswer(a.internal);
              }}
              className="flex w-full flex-col items-start rounded-lg px-2.5 py-2 text-start transition-colors hover:bg-accent disabled:opacity-50"
            >
              <span className="text-sm">{a.label}</span>
              {a.hint && <span className="text-xs text-muted-foreground">{a.hint}</span>}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
