// The calls behind shared expenses (spec 65). Every change refreshes the
// money views; an import may also make the "Shared expenses" category.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SharedImportInput } from "@shared/types";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { refreshLedger } from "@/lib/query-keys";
import { s } from "@/strings";

export { useSharedGroups } from "@/lib/hooks";

/** What the import would do, asked again as the form changes. The file's text stays out of the key. */
export const useSharedPreview = (input: SharedImportInput | null, fileKey: number) =>
  useQuery({
    queryKey: ["shared:preview", fileKey, input && { ...input, text: "" }],
    queryFn: () => call("shared:preview", input as SharedImportInput),
    enabled: input !== null,
    placeholderData: (prev) => prev,
    staleTime: 0,
    gcTime: 0,
  });

export function useImportShared() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SharedImportInput) => call("shared:import", input),
    onSettled: () => refreshLedger(client),
    onError: (e) => showFailure(e, s.shared.failed.import),
  });
}

export function useSetSharedRate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (args: { accountId: number; currency: string; rate: number | null }) => call("shared:setRate", args),
    onSettled: () => refreshLedger(client),
    onError: (e) => showFailure(e, s.shared.failed.rate),
  });
}

export function useRemoveShared() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (accountId: number) => call("shared:remove", { accountId }),
    onSettled: () => refreshLedger(client),
    onError: (e) => showFailure(e, s.shared.failed.remove),
  });
}
