// What the Transactions list shows (spec 17): sort and filters, kept in the
// URL so Home links and Back work (spec 55: Paid with is `paid=bit,none`;
// spec 62: `day_from`, `day_to`, and `min`, `max` in agorot). Turns them into
// one core filter; core does the sorting and filtering. Spec 31: the column
// headers pick the sort, spec 62: each header also holds its column's filter.

import {
  PAID_WITH,
  type Account,
  type Agorot,
  type Category,
  type Flow,
  type IsoDate,
  type PaidWith,
  type TransactionFilter,
  type TransactionSort,
} from "@shared/types";
import { parseShekels, shekelText } from "@shared/money";
import { s } from "@/strings";
import { idsUnder, type CategoryIndex } from "@/lib/categories";
import { formatDateNumeric } from "@/lib/format";
import { parseDate, toIsoDate } from "@/lib/month";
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

/** spec 62: the columns with a filter. The account column filters but does not sort. */
export type FilterColumn = SortColumn | "account";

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
  /** spec 62: days inside the shown period; left out means no limit. */
  dayFrom?: IsoDate;
  dayTo?: IsoDate;
  /** spec 62: the size of a row, money in or out; left out means no limit. */
  amountMin?: Agorot;
  amountMax?: Agorot;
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

/** A real yyyy-mm-dd day from the address, or nothing. */
const day = (raw: string | null): IsoDate | undefined =>
  raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) && toIsoDate(parseDate(raw)) === raw ? raw : undefined;
/** Whole agorot from the address, or nothing. */
const agorot = (raw: string | null): Agorot | undefined =>
  raw && /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : undefined;

export function readView(params: URLSearchParams): ListView {
  const cats = (params.get("category") ?? "").split(",").filter(Boolean);
  const sort = params.get("sort");
  let amountMin = agorot(params.get("min"));
  let amountMax = agorot(params.get("max"));
  // Core refuses a range that runs backwards, so a hand-typed one is dropped.
  if (amountMin !== undefined && amountMax !== undefined && amountMin > amountMax) amountMin = amountMax = undefined;
  return {
    categories: unique(cats.map((c) => (c === "none" ? null : Number(c))).filter((c) => c === null || (Number.isSafeInteger(c) && c > 0))),
    accounts: unique(ids(params.get("account"))),
    flows: unique((params.get("flow") ?? "").split(",").filter(isFlowChoice)),
    paidWith: unique((params.get("paid") ?? "").split(",").filter(isPaidChoice).map((p) => (p === "none" ? null : p))),
    pending: params.get("pending") === "1",
    review: params.get("review") === "1",
    dayFrom: day(params.get("day_from")),
    dayTo: day(params.get("day_to")),
    amountMin,
    amountMax,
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
  put("day_from", view.dayFrom ?? null);
  put("day_to", view.dayTo ?? null);
  put("min", view.amountMin?.toString() ?? null);
  put("max", view.amountMax?.toString() ?? null);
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

/** Every filter off; the sort stays. The search text is the page's, not the view's. */
export function clearFilters(view: ListView): ListView {
  return {
    ...view,
    categories: [],
    accounts: [],
    flows: [],
    paidWith: [],
    pending: false,
    review: false,
    dayFrom: undefined,
    dayTo: undefined,
    amountMin: undefined,
    amountMax: undefined,
  };
}

/** spec 62: which column headers show an active filter. */
export function filteredColumns(view: ListView, search: string): Record<FilterColumn, boolean> {
  return {
    date: view.dayFrom !== undefined || view.dayTo !== undefined,
    name: search.trim() !== "" || view.pending || view.review,
    category: view.categories.length > 0,
    account: view.accounts.length > 0 || view.paidWith.length > 0,
    amount: view.flows.length > 0 || view.amountMin !== undefined || view.amountMax !== undefined,
  };
}

export function hasFilters(view: ListView): boolean {
  return Object.values(filteredColumns(view, "")).some(Boolean);
}

/** Card bills show when asked for, by the toggle or the card bills flow. */
export function showsCardBills(view: ListView, toggled: boolean): boolean {
  return toggled || view.flows.includes("card_bills");
}

export interface AmountRange {
  min?: Agorot;
  max?: Agorot;
  /** `amount`: a box holds something that is not an amount. `order`: From is above To. */
  problem?: "amount" | "order";
}

/** spec 62: the two amount boxes as typed, in shekels. An empty box is no limit. */
export function readAmountRange(minText: string, maxText: string): AmountRange {
  const end = (text: string) => (text.trim() === "" ? undefined : parseShekels(text));
  const min = end(minText);
  const max = end(maxText);
  if (min === null || max === null) return { problem: "amount" };
  if (min !== undefined && max !== undefined && min > max) return { problem: "order" };
  return { min, max };
}

/** "₪50 to ₪200", "From ₪50", "Up to ₪200"; days read the same way. */
function rangeText(from: string | undefined, to: string | undefined): string {
  const r = s.txTools.range;
  if (from !== undefined && to !== undefined) return r.between(from, to);
  return from !== undefined ? r.from(from) : r.upTo(to ?? "");
}

export interface FilterChip {
  key: string;
  text: string;
  /** Category chips carry their category (null: uncategorized) for the dot. */
  category?: Category | null;
  /** Paid with chips carry their way to pay (null: not set) for the icon. */
  paidWith?: PaidWith | null;
  /** The search chip: taking it off empties the search box, the view stays. */
  clearsSearch?: boolean;
  /** The view with this filter taken off. */
  remove: ListView;
}

/** The active filters, one chip each. Needs review shows in its own switch. */
export function chipsFor(
  view: ListView,
  index: CategoryIndex,
  accountById: Map<number, Account>,
  walletId: number | null = null,
  search = "",
  groupNames?: Map<number, string>,
): FilterChip[] {
  const chips: FilterChip[] = [];
  if (view.dayFrom !== undefined || view.dayTo !== undefined) {
    const text = rangeText(view.dayFrom && formatDateNumeric(view.dayFrom), view.dayTo && formatDateNumeric(view.dayTo));
    chips.push({ key: "days", text, remove: { ...view, dayFrom: undefined, dayTo: undefined } });
  }
  if (search.trim()) chips.push({ key: "search", text: s.txTools.filter.search(search.trim()), clearsSearch: true, remove: view });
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
    const text = id === walletId ? s.cash.chip : a ? accountLabel(a) : (groupNames?.get(id) ?? String(id));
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
  if (view.amountMin !== undefined || view.amountMax !== undefined) {
    const shekels = (a: Agorot | undefined) => (a === undefined ? undefined : `₪${shekelText(a)}`);
    const text = rangeText(shekels(view.amountMin), shekels(view.amountMax));
    chips.push({ key: "amount", text, remove: { ...view, amountMin: undefined, amountMax: undefined } });
  }
  return chips;
}

export function toFilter(
  view: ListView,
  index: CategoryIndex,
  base: { from: string; to: string; search?: string; showBills: boolean },
): TransactionFilter {
  // spec 62: the chosen days only narrow the shown period, never widen it.
  const from = view.dayFrom && view.dayFrom > base.from ? view.dayFrom : base.from;
  const to = view.dayTo && view.dayTo < base.to ? view.dayTo : base.to;
  const f: TransactionFilter = { from, to };
  if (base.search) f.search = base.search;
  if (view.review) f.needsReview = true;
  if (view.pending) f.pending = true;
  if (view.categories.length) {
    f.categoryIds = unique(view.categories.flatMap((c) => (c === null ? [null] : idsUnder(index, c))));
  }
  if (view.accounts.length) f.accountIds = [...view.accounts];
  if (view.flows.length) f.flows = unique(view.flows.flatMap((c) => FLOW_CHOICES[c]));
  if (view.paidWith.length) f.paidWith = [...view.paidWith];
  if (view.amountMin !== undefined) f.amountMin = view.amountMin;
  if (view.amountMax !== undefined) f.amountMax = view.amountMax;
  if (!showsCardBills(view, base.showBills)) f.hideInternal = true;
  if (view.sort !== "date") f.sort = view.sort;
  return f;
}
