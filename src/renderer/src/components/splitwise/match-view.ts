// What the Match Splitwise screen shows, worked out without React (spec 65).

import type { SharedItem, SharedPayment } from "@shared/types";
import { s } from "@/strings";
import { formatForeign } from "@/lib/format";

export type MatchTab = SharedItem["state"] | "all";
export const MATCH_TABS: MatchTab[] = ["open", "matched", "out", "all"];

export const readTab = (text: string | null): MatchTab => MATCH_TABS.find((t) => t === text) ?? "open";

/** The items of one group, or of all of them. */
export const inGroup = (items: SharedItem[], group: number | null): SharedItem[] =>
  group === null ? items : items.filter((i) => i.accountId === group);

export const inTab = (items: SharedItem[], tab: MatchTab): SharedItem[] =>
  tab === "all" ? items : items.filter((i) => i.state === tab);

/** Those the user has yet to answer. What is older than the synced history does not wait. */
export const waiting = (items: SharedItem[]): SharedItem[] => items.filter((i) => i.state === "open" && i.historyFrom === null);

/** Under All an answered line stays in the list, so the next one that waits is chosen: below it, else from the top. */
export function nextOpen(items: SharedItem[], from: number): { id: number; index: number } | null {
  const waits = items.flatMap((i, index) => (waiting([i]).length > 0 && index !== from ? [{ id: i.id, index }] : []));
  return waits.find((w) => w.index > from) ?? waits[0] ?? null;
}

// ---- Searching and sorting ----

export const SORTS = ["match", "newest", "oldest", "largest", "name"] as const;
export type Sort = (typeof SORTS)[number];

/** Core sends both lists with the best match first. */
export function sorted<T extends { date: string; description: string }>(rows: T[], sort: Sort, size: (row: T) => number): T[] {
  if (sort === "match") return rows;
  const compare: Record<Exclude<Sort, "match">, (a: T, b: T) => number> = {
    newest: (a, b) => b.date.localeCompare(a.date),
    oldest: (a, b) => a.date.localeCompare(b.date),
    largest: (a, b) => size(b) - size(a),
    name: (a, b) => a.description.localeCompare(b.description, "he"),
  };
  return [...rows].sort(compare[sort]);
}

export const itemSize = (i: SharedItem): number => Math.abs(i.money ?? i.cost);

/** Every word must be somewhere: the name, a person, the category, the group, an amount or the date. */
export function findItems(items: SharedItem[], text: string): SharedItem[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((i) => {
    const amounts = [i.money, i.cost, i.share].map((n) => (n === null ? "" : (Math.abs(n) / 100).toFixed(2)));
    const [y, m, d] = i.date.split("-");
    const all = [i.description, i.category, i.group, ...i.people.map((p) => p.name), ...amounts, `${d}-${m}-${y}`, i.payment?.description ?? ""]
      .join(" ")
      .toLowerCase();
    return words.every((w) => all.includes(w));
  });
}

// ---- Who was in it ----

export interface Part {
  name: string;
  /** Null when the file cannot say. */
  amount: number | null;
}

/** Everyone who paid, and everyone it was for, the user first. */
export function whoWasIn(item: SharedItem): { payers: Part[]; receivers: Part[]; complete: boolean } {
  const known = item.share !== null;
  const you = s.match.youCapital;
  return {
    payers: [
      { name: you, amount: item.money === null ? null : Math.abs(item.money) },
      ...item.people.filter((p) => p.net > 0).map((p) => ({ name: p.name, amount: known ? p.net : null })),
    ],
    receivers: [
      ...(item.share ? [{ name: you, amount: item.share }] : []),
      ...item.people.filter((p) => p.net < 0).map((p) => ({ name: p.name, amount: -p.net })),
    ],
    complete: known,
  };
}

/** The file says none of it was the user's own spending. */
export const notForMe = (item: SharedItem): boolean => item.kind === "expense" && item.share === 0;

/** "Splitwise puts full names in the file"; a list line has room for the first. */
const first = (name: string): string => name.split(" ")[0] ?? name;

/** One short line: "For you, Omer", "Only for Rona · Paid with Omer", "Omer paid you back". */
export function whoLine(item: SharedItem): string {
  if (item.people.length === 0) return "";
  const names = (parts: { name: string }[]) => parts.map((p) => first(p.name)).join(", ");
  if (item.kind === "payment") return (item.money ?? 0) > 0 ? s.match.settleFrom(names(item.people)) : s.match.settleTo(names(item.people));
  const owing = names(item.people.filter((p) => p.net < 0));
  const payers = names(item.people.filter((p) => p.net > 0));
  const forWhom = notForMe(item) ? s.match.onlyFor(owing) : s.match.forWhom(item.share ? `${s.match.you}, ${owing}` : owing);
  return payers ? `${forWhom} · ${s.match.paidWith(payers)}` : forWhom;
}

export interface Suggestion {
  item: SharedItem;
  payment: SharedPayment;
}

/** The clear suggestions the user has not answered. */
export const suggestionsIn = (items: SharedItem[]): Suggestion[] =>
  items.flatMap((item) => (item.state === "open" && item.payment ? [{ item, payment: item.payment }] : []));

/** The chosen item, or the one now in its place after it left the list. */
export function currentItem(items: SharedItem[], chosen: { id: number; index: number } | null): SharedItem | undefined {
  return items.find((i) => i.id === chosen?.id) ?? items[Math.min(chosen?.index ?? 0, items.length - 1)];
}

/** The payment ticked before the user picks: its own, the suggestion, or a free one of the same amount. */
export function firstChoice(item: SharedItem, candidates: SharedPayment[]): number | null {
  if (item.payment && candidates.some((c) => c.id === item.payment?.id)) return item.payment.id;
  return candidates.find((c) => c.exact && c.matchedTo === null)?.id ?? null;
}

/** The money of the line: what moved, or the whole bill when several people paid. */
export const itemAmount = (item: SharedItem): string => formatForeign(item.money ?? item.cost, item.currency);
