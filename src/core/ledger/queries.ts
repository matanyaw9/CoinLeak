// What the screens ask for: the transaction list, its day totals, and month
// totals. Every total is computed here in SQL over LEDGER_SQL, so the window
// only renders numbers. Months follow the row `date`.

import type { SQLInputValue } from "node:sqlite";
import type {
  Agorot,
  CategorySource,
  DayTotal,
  Flow,
  IsoDate,
  IsoMonth,
  MonthSummary,
  PaidWith,
  PaidWithSource,
  ReviewFlag,
  SharedPerson,
  SharedRowInfo,
  ScrapedStatus,
  TransactionFilter,
  TransactionList,
  TransactionRow,
  TransactionSort,
  TrendPoint,
  TxnSource,
} from "@shared/types";
import type { Db } from "../db";
import { addMonths, assertMonth, israelMonth } from "./dates";
import { LEDGER_SQL } from "./flow";
import { monthRange, NEEDS_REVIEW_SQL, periodSummary, trendPoint } from "./period";
import { FLOWS, assertIds, assertOptionalDate, check, isId } from "./validate";
import { whoOf } from "./shared-who";
import { getCashWallet } from "./cash";
import { isCashWithdrawal } from "./cash-patterns";
import { cardBillHintsOf } from "./card-bills";
import { isPaidWith } from "./paid-with";
import { isTracked } from "./shared-match";

const WITH_LEDGER = `WITH ledger AS (${LEDGER_SQL})`;

// ---- Transactions ----

interface LedgerRow {
  id: number;
  account_id: number;
  date: IsoDate;
  day: IsoDate;
  moved_to: IsoDate | null;
  processed_date: IsoDate | null;
  amount: Agorot;
  original_amount: Agorot | null;
  original_currency: string | null;
  description: string;
  memo: string | null;
  status: ScrapedStatus;
  installment_number: number | null;
  installment_total: number | null;
  category_id: number | null;
  category_source: CategorySource | null;
  note: string | null;
  excluded: number;
  rule_id: number | null;
  source: TxnSource;
  internal: number;
  internal_by_user: number;
  card_bill_account_id: number | null;
  flow: Flow;
  flag_uncategorized: number;
  flag_possible_card_bill: number;
  flag_gone: number;
  gone_at: string | null;
  paid_with: PaidWith | null;
  shared_kind: SharedRowInfo["kind"] | null;
  shared_group: string;
  shared_currency: string;
  shared_cost: number;
  shared_net: number;
  shared_paid: number | null;
  shared_matching: string;
  shared_money_back: number;
  shared_people: string;
  counted: Agorot;
  match_kind: SharedRowInfo["kind"] | null;
  match_group: string;
  match_description: string;
  match_date: IsoDate;
  matched_shared_id: number | null;
  paid_with_source: PaidWithSource | null;
}

/**
 * Newest first unless `sort` says otherwise (spec 17). Empty arrays in the
 * filter mean "no constraint". A category id also matches its children and
 * grandchildren; `null` matches the rows Needs review
 * calls uncategorized (spending or income with no category).
 * Trashed rows show only when `flows` asks for them.
 */
export function listTransactions(db: Db, filter: TransactionFilter = {}): TransactionRow[] {
  const where: string[] = [];
  const params: SQLInputValue[] = [];
  const marks = (n: number): string => Array(n).fill("?").join(", ");

  check(typeof filter === "object" && filter !== null);
  assertOptionalDate(filter.from);
  assertOptionalDate(filter.to);
  if (filter.from) {
    where.push("ledger.day >= ?");
    params.push(filter.from);
  }
  if (filter.to) {
    where.push("ledger.day <= ?");
    params.push(filter.to);
  }

  if (filter.accountIds !== undefined) assertIds(filter.accountIds);
  if (filter.accountIds?.length) {
    // A payment matched to a Splitwise group belongs to it too (spec 65).
    const list = marks(filter.accountIds.length);
    where.push(
      `(ledger.account_id IN (${list}) OR ledger.matched_shared_id IN (SELECT id FROM transactions WHERE account_id IN (${list})))`,
    );
    params.push(...filter.accountIds, ...filter.accountIds);
  }

  if (filter.categoryIds !== undefined) {
    check(Array.isArray(filter.categoryIds) && filter.categoryIds.every((id) => id === null || isId(id)));
  }
  if (filter.categoryIds?.length) {
    const ids = filter.categoryIds.filter(isId);
    const parts: string[] = [];
    if (filter.categoryIds.includes(null)) parts.push("ledger.flag_uncategorized");
    if (ids.length) {
      const list = marks(ids.length);
      parts.push(
        `ledger.category_id IN (${list}) OR ledger.category_parent_id IN (${list}) OR ledger.category_grandparent_id IN (${list})`,
      );
      params.push(...ids, ...ids, ...ids);
    }
    where.push(`(${parts.join(" OR ")})`);
  }

  if (filter.flows !== undefined) {
    check(Array.isArray(filter.flows) && filter.flows.every((f) => FLOWS.includes(f)));
  }
  if (filter.flows?.length) {
    where.push(`ledger.flow IN (${marks(filter.flows.length)})`);
    params.push(...filter.flows);
  }
  if (!filter.flows?.includes("trashed")) where.push("ledger.flow <> 'trashed'");

  check(filter.hideInternal === undefined || typeof filter.hideInternal === "boolean");
  if (filter.hideInternal) where.push("ledger.flow <> 'internal'");

  check(filter.search === undefined || typeof filter.search === "string");
  const search = filter.search?.trim();
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    const parts = ["description", "memo", "note"].map((column) => `ledger.${column} LIKE ? ESCAPE '\\'`);
    params.push(like, like, like);
    const amount = searchedAmount(search);
    if (amount) {
      for (const sql of ROW_AMOUNTS_SQL) {
        parts.push(`${sql} BETWEEN ? AND ?`);
        params.push(...amount);
      }
    }
    where.push(`(${parts.join(" OR ")})`);
  }

  check(filter.needsReview === undefined || typeof filter.needsReview === "boolean");
  if (filter.needsReview !== undefined) {
    where.push(`${NEEDS_REVIEW_SQL} = ?`);
    params.push(filter.needsReview ? 1 : 0);
  }

  // A row the bank dropped keeps its stored 'pending' status, counted or not, but it is not pending.
  check(filter.pending === undefined || typeof filter.pending === "boolean");
  if (filter.pending !== undefined) {
    where.push(`(ledger.status = 'pending' AND ledger.gone_at IS NULL) = ?`);
    params.push(filter.pending ? 1 : 0);
  }

  // spec 62: by size, so money in and money out of that size both match; flows narrow the direction.
  const { amountMin, amountMax } = filter;
  for (const end of [amountMin, amountMax]) check(end === undefined || (Number.isSafeInteger(end) && end >= 0));
  check(amountMin === undefined || amountMax === undefined || amountMin <= amountMax);
  // spec 65: a Splitwise expense is found by the whole bill too, when that is in shekels.
  if (amountMin !== undefined || amountMax !== undefined) {
    const ends = [amountMin ?? 0, amountMax ?? Number.MAX_SAFE_INTEGER];
    where.push("(ABS(ledger.amount) BETWEEN ? AND ? OR (s.currency = 'ILS' AND s.cost BETWEEN ? AND ?))");
    params.push(...ends, ...ends);
  }

  // spec 55: any of the chosen ways to pay; `null` is the rows with none set.
  if (filter.paidWith !== undefined) {
    check(Array.isArray(filter.paidWith) && filter.paidWith.every((p) => p === null || isPaidWith(p)));
  }
  if (filter.paidWith?.length) {
    const chosen = filter.paidWith.filter(isPaidWith);
    const parts: string[] = [];
    if (filter.paidWith.includes(null)) parts.push("ledger.paid_with IS NULL");
    if (chosen.length) parts.push(`ledger.paid_with IN (${marks(chosen.length)})`);
    where.push(`(${parts.join(" OR ")})`);
    params.push(...chosen);
  }

  const sort = filter.sort ?? "date";
  check(SORTS.includes(sort));
  const sql = `${WITH_LEDGER} SELECT ledger.*, s.kind AS shared_kind, a.name AS shared_group, s.currency AS shared_currency,
      s.cost AS shared_cost, s.net AS shared_net, s.paid AS shared_paid,
      s.matching AS shared_matching, s.money_back AS shared_money_back, s.people AS shared_people,
      m.kind AS match_kind, ma.name AS match_group, mt.description AS match_description, mt.date AS match_date
    FROM ledger
      LEFT JOIN shared_expenses s ON s.transaction_id = ledger.id
      LEFT JOIN accounts a ON a.id = ledger.account_id
      LEFT JOIN shared_expenses m ON m.transaction_id = ledger.matched_shared_id
      LEFT JOIN transactions mt ON mt.id = ledger.matched_shared_id
      LEFT JOIN accounts ma ON ma.id = mt.account_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY ${ORDER_SQL[sort]}`;
  const wallet = getCashWallet(db)?.id ?? null;
  const cardBillHint = cardBillHintsOf(db);
  const rows = (db.prepare(sql).all(...params) as unknown as LedgerRow[]).map((r) => toTransactionRow(r, wallet, cardBillHint));
  // SQLite has no Hebrew-aware natural order, so names sort here.
  if (sort === "name") return rows.sort(byName);
  if (sort === "name_desc") return rows.sort(byNameDesc);
  if (sort === "category" || sort === "category_desc") return byCategory(db, rows, sort === "category_desc");
  return rows;
}

/**
 * Every amount a row shows, by size: its own, what it counts as, the foreign one, and for
 * a Splitwise expense (spec 65) the whole bill, what is owed and the user's share.
 */
const ROW_AMOUNTS_SQL = [
  "ABS(ledger.amount)",
  "ABS(ledger.counted)",
  "ABS(ledger.original_amount)",
  "s.cost",
  "ABS(s.net)",
  "(s.paid - s.net)",
];

/** The sizes a search like "1,250", "₪80" or "12.5" asks for, both ends included; a whole number takes any agorot. Null for other text. */
function searchedAmount(search: string): [Agorot, Agorot] | null {
  const found = /^[-+]?₪?(\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.(\d{1,2}))?$/.exec(search);
  if (!found) return null;
  const whole = Number((found[1] ?? "").replaceAll(",", "")) * 100;
  if (found[2] === undefined) return [whole, whole + 99];
  const exact = whole + Number(found[2].padEnd(2, "0"));
  return [exact, exact];
}

/** The listed rows plus each day's spending and income over those same rows (spec 25). */
export function listTransactionsWithDays(db: Db, filter: TransactionFilter = {}): TransactionList {
  const rows = listTransactions(db, filter);
  return { rows, days: dayTotals(rows) };
}

/** Per day, newest first: spending after refunds and income, by the flow each row has. */
export function dayTotals(rows: TransactionRow[]): DayTotal[] {
  const byDate = new Map<IsoDate, DayTotal>();
  for (const row of rows) {
    const day = byDate.get(row.date) ?? { date: row.date, spent: 0, income: 0 };
    if (row.flow === "spending" || row.flow === "refund") day.spent -= row.counted;
    if (row.flow === "income") day.income += row.counted;
    byDate.set(row.date, day);
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

const SORTS: readonly TransactionSort[] = ["date", "date_asc", "amount_desc", "amount_asc", "name", "name_desc", "category", "category_desc"];
// Ties fall back to the newest id first in every order, so a day's rows keep
// the same order whichever way the days go.
const ORDER_SQL: Record<TransactionSort, string> = {
  date: "ledger.day DESC, ledger.id DESC",
  date_asc: "ledger.day ASC, ledger.id DESC",
  amount_desc: "ABS(ledger.amount) DESC, ledger.id DESC",
  amount_asc: "ABS(ledger.amount) ASC, ledger.id DESC",
  name: "ledger.id DESC",
  name_desc: "ledger.id DESC",
  // Newest first here; the category order is applied after, keeping it within a category.
  category: "ledger.day DESC, ledger.id DESC",
  category_desc: "ledger.day DESC, ledger.id DESC",
};
const NAMES = new Intl.Collator(["he", "en"], { numeric: true, sensitivity: "base" });

function byName(a: TransactionRow, b: TransactionRow): number {
  return NAMES.compare(a.description.trim(), b.description.trim()) || b.id - a.id;
}

function byNameDesc(a: TransactionRow, b: TransactionRow): number {
  return NAMES.compare(b.description.trim(), a.description.trim()) || b.id - a.id;
}

/**
 * Spec 20: an internal bank line is money moved into the cash wallet when
 * the matcher sent it there, or when the user marked a withdrawal internal.
 */
function movedToCash(r: LedgerRow, wallet: number | null): boolean {
  if (wallet === null || r.flow !== "internal" || r.account_id === wallet) return false;
  if (r.card_bill_account_id === wallet) return true;
  return r.internal_by_user === 1 && r.card_bill_account_id === null && isCashWithdrawal(r.description, r.amount);
}

/** What Splitwise says about a row of its own (spec 65). */
function sharedOf(r: LedgerRow, kind: SharedRowInfo["kind"]): SharedRowInfo {
  const tracked =
    kind === "expense" && r.shared_net > 0 ? isTracked({ matching: r.shared_matching, moneyBack: r.shared_money_back }) : null;
  return {
    group: r.shared_group,
    kind,
    currency: r.shared_currency,
    cost: r.shared_cost,
    net: r.shared_net,
    paid: r.shared_paid,
    share: r.shared_net < 0 ? -r.shared_net : r.shared_paid === null ? null : Math.max(0, r.shared_paid - r.shared_net),
    tracked,
    beforeHistory: tracked === true && r.internal === 1,
    who: kind === "expense" ? whoOf({ cost: r.shared_cost, net: r.shared_net, people: JSON.parse(r.shared_people) as SharedPerson[] }) : null,
  };
}

function toTransactionRow(r: LedgerRow, wallet: number | null, cardBillHint: ReturnType<typeof cardBillHintsOf>): TransactionRow {
  const flags: ReviewFlag[] = [];
  if (r.flag_uncategorized) flags.push("uncategorized");
  if (r.flag_possible_card_bill) flags.push("possible_card_bill");
  if (r.flag_gone) flags.push("gone");
  // spec 61: a "card bill?" line says which cards it can pay and why none did.
  const hint = r.flag_possible_card_bill ? cardBillHint(r) : null;
  const onlyCandidate = hint?.candidates.length === 1 ? (hint.candidates[0] ?? null) : null;
  return {
    id: r.id,
    accountId: r.account_id,
    date: r.day,
    originalDate: r.moved_to === null ? null : r.date,
    processedDate: r.processed_date,
    amount: r.amount,
    counted: r.counted,
    originalAmount: r.original_amount,
    originalCurrency: r.original_currency,
    description: r.description,
    memo: r.memo,
    status: r.flow === "gone" ? "gone" : r.status,
    dropped: r.gone_at !== null,
    installment:
      r.installment_number !== null && r.installment_total !== null
        ? { number: r.installment_number, total: r.installment_total }
        : null,
    categoryId: r.category_id,
    categorySource: r.category_source,
    note: r.note,
    excluded: r.excluded === 1,
    flow: r.flow,
    flags,
    ruleId: r.rule_id,
    source: r.source,
    movedToCash: movedToCash(r, wallet),
    paidWith: r.paid_with,
    paidWithSource: r.paid_with_source,
    paysCardAccountId: r.flow === "internal" && r.card_bill_account_id !== wallet ? r.card_bill_account_id : onlyCandidate,
    ...(r.shared_kind !== null && {
      shared: sharedOf(r, r.shared_kind),
    }),
    ...(r.match_kind !== null && {
      match: { id: r.matched_shared_id as number, group: r.match_group, kind: r.match_kind, description: r.match_description, date: r.match_date },
    }),
    ...(hint && { cardCandidates: hint.candidates, cardBillReason: hint.reason }),
  };
}

// ---- Summaries ----
// The sums live in period.ts (spec 16); a month is a range of its days.

export { spendingByParent, totals, type Totals } from "./period";

/** Income, spending after refunds, spending by category and by day (to today in the current month). */
export function monthSummary(db: Db, month: IsoMonth, opts: { now?: Date } = {}): MonthSummary {
  assertMonth(month);
  const p = periodSummary(db, monthRange(month), opts);
  return {
    month,
    income: p.income,
    spending: p.spending,
    transfers: p.transfers,
    byCategory: p.byCategory,
    byParent: p.byParent,
    byDay: p.series.map((x) => ({ date: x.from, amount: x.amount })),
    needsReview: p.needsReview,
  };
}

/** The last `months` calendar months, oldest first, ending with the month of
 *  `now` in Israel time. Months without rows are zeros. */
export function trend(db: Db, months: number, opts: { now?: Date } = {}): TrendPoint[] {
  check(Number.isSafeInteger(months) && months >= 1 && months <= 240);
  const last = israelMonth(opts.now ?? new Date());
  return Array.from({ length: months }, (_, i) => trendPoint(db, addMonths(last, i - months + 1)));
}

/**
 * Sorted by the category's full path ("Groceries & Shop / Groceries"), A to Z
 * or Z to A, uncategorized rows last either way. Rows that tie keep their
 * order (newest first): Array.prototype.sort is stable.
 */
function byCategory(db: Db, rows: TransactionRow[], descending: boolean): TransactionRow[] {
  const cats = db.prepare("SELECT id, name, parent_id FROM categories").all() as unknown as {
    id: number;
    name: string;
    parent_id: number | null;
  }[];
  const byId = new Map(cats.map((c) => [c.id, c]));
  const pathOf = (id: number): string => {
    const names: string[] = [];
    for (let c = byId.get(id); c && names.length < 4; c = c.parent_id === null ? undefined : byId.get(c.parent_id)) {
      names.unshift(c.name.trim());
    }
    return names.join(" / ");
  };
  const paths = new Map(cats.map((c) => [c.id, pathOf(c.id)]));
  const sign = descending ? -1 : 1;
  return rows.sort((a, b) => {
    const pa = a.categoryId === null ? null : (paths.get(a.categoryId) ?? null);
    const pb = b.categoryId === null ? null : (paths.get(b.categoryId) ?? null);
    if (pa === null || pb === null) return pa === pb ? 0 : pa === null ? 1 : -1;
    return sign * NAMES.compare(pa, pb);
  });
}
