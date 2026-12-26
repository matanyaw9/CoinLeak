// The calls behind the Match Splitwise screen (spec 65). Every decision toasts
// with Undo and refreshes the money views.

import { createElement, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, CreditCard, Sparkles, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import type { PaymentSort, SharedItem, SharedMatchState } from "@shared/types";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { formatForeign } from "@/lib/format";
import { isMac } from "@/lib/shortcuts";
import { queryKey, refreshLedger } from "@/lib/query-keys";

/** Long enough to read it and take it back. */
const TOAST_MS = 8_000;

const failed = (e: unknown) => showFailure(e, s.errors.failed.update);

export const useSharedItems = () =>
  useQuery({ queryKey: queryKey("shared:items"), queryFn: () => call("shared:items", undefined), staleTime: 0 });

export const useSharedCandidates = (id: number, ask: { search: string; categoryIds: (number | null)[]; sort: PaymentSort }) =>
  useQuery({
    queryKey: queryKey("shared:candidates", { id, ...ask }),
    queryFn: () => call("shared:candidates", { id, ...ask }),
    staleTime: 0,
  });

/** The expense's own category, and the one for all of its Splitwise category. */
export function useItemCategory() {
  const client = useQueryClient();
  const refresh = () => refreshLedger(client);
  const one = useMutation({
    mutationFn: (args: { id: number; categoryId: number | null }) =>
      call("transactions:update", { ids: [args.id], patch: { categoryId: args.categoryId } }),
    onError: failed,
    onSettled: refresh,
  });
  const all = useMutation({
    mutationFn: (args: { name: string; category: { id: number; name: string } }) =>
      call("shared:setCategoryFor", { name: args.name, categoryId: args.category.id }),
    onSuccess: ({ before }, { name, category }) =>
      toast.success(s.match.sorted.allToast(name, category.name), {
        action: {
          label: s.review.undo,
          onClick: () => {
            call("shared:setCategoryFor", { name, categoryId: before })
              .then(() => toast(s.review.undone), failed)
              .finally(() => void refresh());
          },
        },
      }),
    onError: failed,
    onSettled: refresh,
  });
  return { busy: one.isPending || all.isPending, setOne: one.mutate, setAll: all.mutate };
}

export type ItemSorting = ReturnType<typeof useItemCategory>;

/** What an answer says once it is saved: its icon is the one on its button. */
interface Said {
  title: string;
  icon?: LucideIcon;
  /** The Splitwise expense it was about. */
  about?: string;
}

/** `onUndone`: the line that is back, to go on from there; only for the Splitwise page, which has Ctrl+Z. */
export function useMatchActions(onUndone?: (id: number) => void) {
  const client = useQueryClient();
  const refresh = () => refreshLedger(client);
  // This visit's answers, the last one at the end, for Ctrl+Z.
  const done = useRef<{ before: SharedMatchState[]; toastId: string | number }[]>([]);
  const restore = useMutation({
    mutationFn: async (before: SharedMatchState[]) => {
      await call("shared:restore", { states: before });
      await refresh();
    },
    onSuccess: (_, before) => {
      toast(s.review.undone);
      const [first] = before;
      if (first) onUndone?.(first.id);
    },
    onError: failed,
  });
  const run = useMutation({
    mutationFn: ({ act }: { act: () => Promise<{ before: SharedMatchState[] }>; said: Said }) => act(),
    onSuccess: ({ before }, { said: { title, icon, about } }) => {
      const toastId = toast.success(title, {
        ...(icon && { icon: createElement(icon, { className: "size-4 text-primary" }) }),
        ...(about && { description: createElement("bdi", null, about) }),
        duration: TOAST_MS,
        action: {
          label: onUndone ? s.match.said.undo(isMac() ? "Cmd+Z" : "Ctrl+Z") : s.review.undo,
          onClick: () => {
            done.current = done.current.filter((d) => d.before !== before);
            restore.mutate(before);
          },
        },
      });
      done.current.push({ before, toastId });
    },
    onError: failed,
    onSettled: refresh,
  });
  const busy = run.isPending || restore.isPending;
  const say = (act: () => Promise<{ before: SharedMatchState[] }>, said: Said) => run.mutate({ act, said });
  return {
    busy,
    /** Takes back the last answer still standing. */
    undoLast: () => {
      const last = busy ? undefined : done.current.pop();
      if (!last) return;
      toast.dismiss(last.toastId);
      restore.mutate(last.before);
    },
    matchAll: (pairs: { id: number; bankId: number }[]) =>
      say(() => call("shared:match", { pairs }), { title: s.match.matchedToast(pairs.length) }),
    match: (item: SharedItem, bankId: number) =>
      say(() => call("shared:match", { pairs: [{ id: item.id, bankId }] }), { title: s.match.said.matched, icon: Sparkles, about: item.description }),
    unmatch: (item: Pick<SharedItem, "id" | "description">) => say(() => call("shared:unmatch", { id: item.id }), { title: s.match.unmatchedToast, about: item.description }),
    setBack: (item: SharedItem, category: { id: number; name: string }, all: boolean) =>
      say(() => call("shared:setBack", { id: item.id, categoryId: category.id, all }), {
        title: s.match.said.card(formatForeign(item.owed ?? 0, item.currency), category.name),
        icon: CreditCard,
        about: all && item.alike > 1 ? s.match.said.all(item.description, item.alike) : item.description,
      }),
    endRule: (id: number) => say(() => call("shared:endBackRule", { id }), { title: s.match.ruleEnded }),
    /** `category`: where the share goes, when there is one to count. */
    setOwn: (item: SharedItem, own: boolean, category?: string) =>
      say(() => call("shared:setOwn", { id: item.id, own }), {
        title: !own ? s.match.backToast : item.share && category ? s.match.said.cash(formatForeign(item.share, item.currency), category) : s.match.said.cashNothing,
        ...(own && { icon: Banknote }),
        about: item.description,
      }),
  };
}
