// Sorting rows by hand, on Transactions and on Splitwise: sets the category,
// then says so, or offers "Always put X in Y?" (spec 09, 13).

import { toast } from "sonner";
import type { Category } from "@shared/types";
import { s } from "@/strings";
import { showFailure } from "@/lib/failure";
import { useUpdateTransactions } from "@/lib/hooks";
import { shouldOfferRule, suggestFor, type SortedRow } from "@/lib/review-rows";
import { useAddKnownPlace } from "@/lib/rule-actions";
import { useRuleEditor } from "@/components/rules/rule-editor-provider";
import { offerRule } from "./rule-offer";

const failed = (e: unknown) => showFailure(e, s.errors.failed.update);

export function useCategorize(onDone?: () => void) {
  const update = useUpdateTransactions();
  const { openEditor } = useRuleEditor();
  const addKnownPlace = useAddKnownPlace();

  const makeRule = (targets: { id: number }[], category?: Category) =>
    suggestFor(targets.map((r) => r.id), category).then((draft) => openEditor({ draft, optIn: true }), failed);

  const offer = (row: SortedRow, category: Category, still = false) =>
    offerRule(
      row,
      category,
      { addKnownPlace: () => addKnownPlace(row.description, category), makeRule: () => void makeRule([row], category) },
      still,
    );

  /** `one`: the row, when it is a single one sorted by hand. */
  const categorize = (ids: number[], category: Category | null, one?: SortedRow) => {
    const offered = one !== undefined && shouldOfferRule(one, category);
    update.mutate(
      { ids, patch: { categoryId: category?.id ?? null } },
      {
        onSuccess: ({ updated }) => {
          if (offered && one && category) void offer(one, category);
          else toast.success(category ? s.transactions.categorized(category.name, updated) : s.transactions.uncategorizedDone(updated));
          onDone?.();
        },
        onError: failed,
      },
    );
  };

  return { makeRule, offer, categorize };
}
