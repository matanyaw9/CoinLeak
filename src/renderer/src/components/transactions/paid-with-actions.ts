// Paid with (spec 55): the call that sets how rows were paid, its Undo, and
// the message after it. Undo puts back each row's value and who chose it.

import { useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { PaidWith, PaidWithState, TransactionRow } from "@shared/types";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { refreshLedger } from "@/lib/query-keys";
import { useShot } from "@/lib/shot";

/** Sets `value` (null: Not set) on the rows. Undo restores each row as it was, grouped so few calls are made. */
export async function setPaidWith(
  rows: TransactionRow[],
  value: PaidWith | null,
): Promise<{ updated: number; undo: () => Promise<unknown> }> {
  const { updated, paidWithBefore } = await call("transactions:update", { ids: rows.map((r) => r.id), patch: { paidWith: value } });
  const undo = async () => {
    for (const group of groupStates(paidWithBefore ?? [])) {
      const { paidWith, paidWithSource } = group[0] as PaidWithState;
      const patch = paidWith === null ? { paidWith: null } : { paidWith, paidWithSource: paidWithSource ?? ("user" as const) };
      await call("transactions:update", { ids: group.map((st) => st.id), patch });
    }
  };
  return { updated, undo };
}

/** Rows that were in the same state go back in one call. */
function groupStates(states: PaidWithState[]): PaidWithState[][] {
  const groups = new Map<string, PaidWithState[]>();
  for (const st of states) {
    const key = `${st.paidWith}|${st.paidWithSource}`;
    groups.set(key, [...(groups.get(key) ?? []), st]);
  }
  return [...groups.values()];
}

/** The row menu's and the bulk bar's Paid with: says how many changed, with Undo like the other actions. */
export function usePaidWith() {
  const client = useQueryClient();
  const refresh = () => refreshLedger(client);
  const failed = (e: unknown) => showFailure(e, s.errors.failed.update);
  const run = useMutation({
    mutationFn: ({ rows, value }: { rows: TransactionRow[]; value: PaidWith | null }) => setPaidWith(rows, value),
    onSuccess: ({ updated, undo }, { value }) => {
      if (updated === 0) return;
      toast.success(value === null ? s.paidWith.cleared(updated) : s.paidWith.done(s.paidWith.label[value], updated), {
        action: {
          label: s.review.undo,
          onClick: () => {
            undo()
              .then(() => toast(s.review.undone), failed)
              .finally(() => void refresh());
          },
        },
      });
    },
    onError: failed,
    onSettled: refresh,
  });
  return {
    set: (rows: TransactionRow[], value: PaidWith | null, after?: () => void) => run.mutate({ rows, value }, { onSuccess: after }),
    busy: run.isPending,
  };
}

/**
 * Screenshot aid (dev start route only, see lib/shot.ts): `?shot=paid-with`
 * selects the first rows that name Bit or PayBox and opens the bulk bar's list.
 */
export function usePaidWithShot(rows: TransactionRow[], select: (ids: Set<number>) => void, open: (open: boolean) => void): void {
  const shot = useShot();
  const ready = rows.length > 0;
  useEffect(() => {
    if (shot !== "paid-with" || !ready) return;
    const id = setTimeout(() => {
      const named = rows.filter((r) => r.paidWith === "bit" || r.paidWith === "paybox");
      select(new Set((named.length >= 2 ? named : rows).slice(0, 3).map((r) => r.id)));
      open(true);
    }, 400);
    return () => clearTimeout(id);
    // Once per load: refreshed rows must not repeat it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot, ready]);
}
