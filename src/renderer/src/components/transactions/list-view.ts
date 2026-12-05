// What the Transactions list shows (spec 17): sort and filters, kept in the
// URL so Home links and Back work (spec 55: Paid with is `paid=bit,none`). Turns them into one core filter; core
// does the sorting and filtering. Spec 31: the column headers pick the sort.

import { PAID_WITH, type Account, type Category, type Flow, type PaidWith, type TransactionFilter, type TransactionSort } from "@shared/types";
import { s } from "@/strings";
import { idsUnder, type CategoryIndex } from "@/lib/categories";
import { accountLabel } from "@/components/common/chips";

/** The flows a person thinks in, each one or more core flows. */
export type FlowChoice = "spending" | "income" | "savings" | "ignored" | "card_bills";

export const FLOW_CHOICES: Record<FlowChoice, Flow[]> = {
  spending: ["spending", "refund"],
  income: ["income"],
  savings: ["transfer"],
  ignored: ["excluded"],
  card_bills: ["internal"],
};

export const SORTS: TransactionSort[] = ["date", "date_asc", "amount_desc", "amount_asc", "name", "name_desc", "category", "category_desc"];

/** spec 31 (F80): the sortable column headers. Description sorts by name. */
export type SortColumn = "date" | "name" | "category" | "amount";

/** Each column's first order, and the order a second click flips it to. */
const COLUMN_SORTS: Record<SortColumn, [TransactionSort, TransactionSort]> = {
  date: ["date", "date_asc"],
  name: ["name", "name_desc"],
  category: ["category", "category_desc"],
  amount: ["amount_desc", "amount_asc"],
};

export function columnOf(sort: TransactionSort): SortColumn {
  return (Object.keys(COLUMN_SORTS) as SortColumn[]).find((c) => COLUMN_SORTS[c].includes(sort)) ?? "date";
}

/** A click on a header: its first order, or the other way when it is the active one. */
export function clickColumn(sort: TransactionSort, column: SortColumn): TransactionSort {
  const [first, flipped] = COLUMN_SORTS[column];
  if (columnOf(sort) !== column) return first;
  return sort === first ? flipped : first;
}

/** The arrow on the active header: down for newest, largest and Z to A first. */
export function sortArrow(sort: TransactionSort): "down" | "up" {
  return sort === "date" || sort === "amount_desc" || sort === "name_desc" || sort === "category_desc" ? "down" : "up";
}

/** The list is grouped by day when sorted by date, either way. */
export function groupsByDay(sort: TransactionSort): boolean {
  return columnOf(sort) === "date";
}

export interface ListView {
  /** As picked: a category stands for everything under it (spec 34). `null` is uncategorized. */
  categories: (number | null)[];
  accounts: number[];
  flows: FlowChoice[];
  /** spec 55: any of these ways to pay; `null` is Not set. */
  paidWith: (PaidWith | null)[];
  pending: boolean;
  review: boolean;
  sort: TransactionSort;
}

const isFlowChoice = (v: string): v is FlowChoice => v in FLOW_CHOICES;
const isPaidChoice = (v: string): v is PaidWith | "none" => v === "none" || PAID_WITH.includes(v as PaidWith);
const isSort = (v: string | null): v is TransactionSort => SORTS.includes(v as TransactionSort);
const ids = (raw: string | null): number[] =>
  (raw ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n > 0);
const unique = <T>(xs: T[]): T[] => [...new Set(xs)];

export function readView(params: URLSearchParams): ListView {
  const cats = (params.get("category") ?? "").split(",").filter(Boolean);
  const sort = params.get("sort");
  return {
    categories: unique(cats.map((c) => (c === "none" ? null : Number(c))).filter((c) => c === null || (Number.isSafeInteger(c) && c > 0))),
    accounts: unique(ids(params.get("account"))),
    flows: unique((params.get("flow") ?? "").split(",").filter(isFlowChoice)),
    paidWith: unique((params.get("paid") ?? "").split(",").filter(isPaidChoice).map((p) => (p === "none" ? null : p))),
    pending: params.get("pending") === "1",
    review: params.get("review") === "1",
    sort: isSort(sort) ? sort : "date",
  };
}

/** The same params with the view written in; anything else is kept. */
export function writeView(params: URLSearchParams, view: ListView): URLSearchParams {
  const next = new URLSearchParams(params);
  const put = (key: string, value: string | null) => (value ? next.set(key, value) : next.delete(key));
  put("category", view.categories.map((c) => (c === null ? "none" : String(c))).join(","));
  put("account", view.accounts.join(","));
  put("flow", view.flows.join(","));
  put("paid", view.paidWith.map((p) => p ?? "none").join(","));
  put("pending", view.pending ? "1" : null);
  put("review", view.review ? "1" : null);
  put("sort", view.sort === "date" ? null : view.sort);
  return next;
}

/** Clicking a row's category: show exactly that category, keep the rest. */
export function onlyCategory(view: ListView, id: number | null): ListView {
  return { ...view, categories: [id] };
}

export function toggle<T>(xs: T[], x: T): T[] {
  return xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x];
}

/** Every filter off; the sort stays. */
export function clearFilters(view: ListView): ListView {
  return { ...view, categories: [], accounts: [], flows: [], paidWith: [], pending: false, review: false };
}

export function hasFilters(view: ListView): boolean {
  return view.categories.length + view.accounts.length + view.flows.length + view.paidWith.length > 0 || view.pending || view.review;
}

/** Card bills show when asked for, by the toggle or the card bills flow. */
export function showsCardBills(view: ListView, toggled: boolean): boolean {
  return toggled || view.flows.includes("card_bills");
}

export interface FilterChip {
  key: string;
  text: string;
  /** Category chips carry their category (null: uncategorized) for the dot. */
  category?: Category | null;
  /** Paid with chips carry their way to pay (null: not set) for the icon. */
  paidWith?: PaidWith | null;
  /** The view with this filter taken off. */
  remove: ListView;
}

/** The active filters, one chip each. Needs review shows in its own switch. */
export function chipsFor(
  view: ListView,
  index: CategoryIndex,
  accountById: Map<number, Account>,
  walletId: number | null = null,
): FilterChip[] {
  const chips: FilterChip[] = [];
  for (const id of view.categories) {
    const category = id === null ? null : (index.byId.get(id) ?? null);
    chips.push({
      key: `c${id ?? "none"}`,
      text: category ? category.name : s.common.uncategorized,
      category,
      remove: { ...view, categories: view.categories.filter((x) => x !== id) },
    });
  }
  for (const id of view.accounts) {
    const a = accountById.get(id);
    const text = id === walletId ? s.cash.chip : a ? accountLabel(a) : String(id);
    chips.push({ key: `a${id}`, text, remove: { ...view, accounts: view.accounts.filter((x) => x !== id) } });
  }
  for (const flow of view.flows) {
    chips.push({ key: `f${flow}`, text: s.txTools.flows[flow] ?? flow, remove: { ...view, flows: view.flows.filter((x) => x !== flow) } });
  }
  for (const p of view.paidWith) {
    const label = p === null ? s.paidWith.chipNotSet : s.paidWith.chip(s.paidWith.label[p]);
    chips.push({ key: `p${p ?? "none"}`, text: label, paidWith: p, remove: { ...view, paidWith: view.paidWith.filter((x) => x !== p) } });
  }
  if (view.pending) chips.push({ key: "pending", text: s.txTools.filter.pending, remove: { ...view, pending: false } });
  return chips;
}

export function toFilter(
  view: ListView,
  index: CategoryIndex,
  base: { from: string; to: string; search?: string; showBills: boolean },
): TransactionFilter {
  const f: TransactionFilter = { from: base.from, to: base.to };
  if (base.search) f.search = base.search;
  if (view.review) f.needsReview = true;
  if (view.pending) f.pending = true;
  if (view.categories.length) {
    f.categoryIds = unique(view.categories.flatMap((c) => (c === null ? [null] : idsUnder(index, c))));
  }
  if (view.accounts.length) f.accountIds = [...view.accounts];
  if (view.flows.length) f.flows = unique(view.flows.flatMap((c) => FLOW_CHOICES[c]));
  if (view.paidWith.length) f.paidWith = [...view.paidWith];
  if (!showsCardBills(view, base.showBills)) f.hideInternal = true;
  if (view.sort !== "date") f.sort = view.sort;
  return f;
}
