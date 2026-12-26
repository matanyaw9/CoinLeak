// The calls behind the Match Splitwise screen (spec 65). Every decision toasts
// with Undo and refreshes the money views.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { PaymentSort, SharedMatchState } from "@shared/types";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { queryKey, refreshLedger } from "@/lib/query-keys";

const failed = (e: unknown) => showFailure(e, s.errors.failed.update);

export const useSharedItems = () =>
  useQuery({ queryKey: queryKey("shared:items"), queryFn: () => call("shared:items", undefined), staleTime: 0 });

export const useSharedCandidates = (id: number, ask: { search: string; categoryIds: (number | null)[]; sort: PaymentSort }) =>
  useQuery({
    queryKey: queryKey("shared:candidates", { id, ...ask }),
    queryFn: () => call("shared:candidates", { id, ...ask }),
    staleTime: 0,
  });

export function useMatchActions() {
  const client = useQueryClient();
  const refresh = () => refreshLedger(client);
  const run = useMutation({
    mutationFn: ({ act }: { act: () => Promise<{ before: SharedMatchState[]; added?: number }>; title: string }) => act(),
    onSuccess: ({ before, added }, { title }) =>
      toast.success(title, {
        action: {
          label: s.review.undo,
          onClick: () => {
            call("shared:restore", { states: before, added: added ?? null })
              .then(() => toast(s.review.undone), failed)
              .finally(() => void refresh());
          },
        },
      }),
    onError: failed,
    onSettled: refresh,
  });
  return {
    busy: run.isPending,
    match: (pairs: { id: number; bankId: number }[]) =>
      run.mutate({ act: () => call("shared:match", { pairs }), title: s.match.matchedToast(pairs.length) }),
    unmatch: (id: number) =>
      run.mutate({ act: () => call("shared:unmatch", { id }), title: s.match.unmatchedToast }),
    setBack: (id: number, category: { id: number; name: string }, all: boolean) =>
      run.mutate({ act: () => call("shared:setBack", { id, categoryId: category.id, all }), title: s.match.lessToast(category.name) }),
    endRule: (id: number) => run.mutate({ act: () => call("shared:endBackRule", { id }), title: s.match.ruleEnded }),
    addCash: (id: number) => run.mutate({ act: () => call("shared:addCash", { id }), title: s.match.cashToast }),
    setOwn: (id: number, own: boolean) =>
      run.mutate({ act: () => call("shared:setOwn", { id, own }), title: own ? s.match.outToast : s.match.backToast }),
  };
}
