// Which payment was it? (spec 65): the calls that match a Splitwise expense or
// settle-up to a bank, card or cash row and undo that, and the dialog that
// lists the payments it can be.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Account, TransactionRow } from "@shared/types";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { formatDateNumeric, formatDayShort } from "@/lib/format";
import { refreshLedger } from "@/lib/query-keys";
import { useRoving } from "@/lib/roving";
import { AccountChip } from "@/components/common/chips";
import { Money } from "@/components/common/money";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

type Undo = () => Promise<unknown>;
const failed = (e: unknown) => showFailure(e, s.errors.failed.update);

/** The answers, each with Undo, and which row the dialog asks about. */
export function useSharedPayment() {
  const client = useQueryClient();
  const [asked, setAsked] = useState<TransactionRow | null>(null);
  const [open, setOpen] = useState(false);
  const run = useMutation({
    mutationFn: ({ act }: { act: () => Promise<Undo>; title: string }) => act(),
    onSuccess: (undo, { title }) =>
      toast.success(title, {
        action: {
          label: s.review.undo,
          onClick: () => {
            undo()
              .then(() => toast(s.review.undone), failed)
              .finally(() => void refreshLedger(client));
          },
        },
      }),
    onError: failed,
    onSettled: () => refreshLedger(client),
  });
  return {
    asked,
    open,
    setOpen,
    busy: run.isPending,
    ask: (row: TransactionRow) => {
      setAsked(row);
      setOpen(true);
    },
    link: (row: TransactionRow, bankId: number) =>
      run.mutate({
        title: s.shared.matchedToast,
        act: async () => {
          await call("shared:link", { id: row.id, bankId });
          return () => call("shared:unlink", { bankId });
        },
      }),
    unmatch: (payment: TransactionRow) =>
      run.mutate({
        title: s.shared.unmatchedToast,
        act: async () => {
          const { sharedId } = await call("shared:unlink", { bankId: payment.id });
          return () => call("shared:link", { id: sharedId, bankId: payment.id });
        },
      }),
    own: (row: TransactionRow) =>
      run.mutate({
        title: s.shared.ownToast,
        act: async () => {
          await call("shared:setOwn", { id: row.id, own: true });
          return () => call("shared:setOwn", { id: row.id, own: false });
        },
      }),
  };
}

export function SharedPaymentDialog({
  payment,
  accountById,
}: {
  payment: ReturnType<typeof useSharedPayment>;
  accountById: Map<number, Account>;
}) {
  const { asked, open, setOpen } = payment;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg" closeLabel={s.shared.cancel}>
        {asked && open && (
          <Choices
            row={asked}
            accountById={accountById}
            onPick={(bankId) => {
              setOpen(false);
              payment.link(asked, bankId);
            }}
            onOwn={() => {
              setOpen(false);
              payment.own(asked);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Choices({
  row,
  accountById,
  onPick,
  onOwn,
}: {
  row: TransactionRow;
  accountById: Map<number, Account>;
  onPick: (bankId: number) => void;
  onOwn: () => void;
}) {
  const candidates = useQuery({
    queryKey: ["shared:candidates", row.id],
    queryFn: () => call("shared:candidates", { id: row.id }),
    staleTime: 0,
    gcTime: 0,
  });
  const rows = candidates.data ?? [];
  const { list, item } = useRoving(rows.map((r) => r.id));
  // Only an expense that still asks, and whose share the file says.
  const canOwn = row.flags.includes("shared_payment") && row.shared?.shareKnown === true;
  return (
    <div className="flex min-h-0 flex-col p-7">
      <DialogTitle>{s.shared.paymentTitle(row.description)}</DialogTitle>
      <DialogDescription className="mt-1.5">{s.shared.paymentBody(formatDayShort(row.date))}</DialogDescription>
      <div ref={list} role="group" aria-label={s.shared.choosePayment} className="-mx-3 mt-4 max-h-96 min-h-0 overflow-y-auto">
        {rows.map((r, i) => {
          const account = accountById.get(r.accountId);
          return (
            <button
              key={r.id}
              type="button"
              {...item(i)}
              onClick={() => onPick(r.id)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-start transition-colors outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
            >
              <span className="w-20 shrink-0 text-xs text-muted-foreground tabular-nums">{formatDateNumeric(r.date)}</span>
              <span dir="auto" className="min-w-0 flex-1 truncate text-sm">
                {r.description}
              </span>
              <span className="w-28 shrink-0">{account ? <AccountChip account={account} /> : <span className="text-xs text-muted-foreground">{s.cash.chip}</span>}</span>
              <Money amount={Math.abs(r.amount)} className="w-24 shrink-0 text-end text-[15px]" />
            </button>
          );
        })}
        {candidates.isSuccess && rows.length === 0 && <p className="px-3 py-4 text-sm text-muted-foreground">{s.shared.noPayments}</p>}
        {candidates.isError && <p className="px-3 py-4 text-sm text-muted-foreground">{s.errors.failed.update}</p>}
      </div>
      {canOwn && (
        <div className="mt-5 flex items-center justify-end gap-3">
          <span className="text-xs text-muted-foreground">{s.shared.notHereHint}</span>
          <Button variant="outline" onClick={onOwn}>
            {s.shared.notHere}
          </Button>
        </div>
      )}
    </div>
  );
}
