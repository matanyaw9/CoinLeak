// The Match Splitwise screen (spec 65): what the user paid and settled there,
// the payments each can be, and what the user decides about them. Every
// decision returns how things were, for Undo.

import { PAYMENT_SORTS, type Agorot, type IsoDate, type PaymentSort, type SharedItem, type SharedMatchState, type SharedPayment, type SharedPerson } from "@shared/types";
import { transaction, type Db } from "../db";
import { addManualInTransaction } from "../ledger/cash";
import { dayNumber, daysApart, toIsoDate } from "../ledger/dates";
import { countedOf, PAYMENT_SQL, RATE_ONE, settleShared, suggestedMatches, toShekels, type PaidExpense, type SharedPair } from "../ledger/shared-match";
import { check, isId } from "../ledger/validate";
import { applyRulesInTransaction } from "../rules/engine";

/** Without a search, only payments this near the expense are offered. */
const NEAR_DAYS = 45;
const MOST_CANDIDATES = 60;

/** Rows `t`, `s` of the Splitwise expenses the user paid and the settle-ups, still in the group. */
export const MINE_SQL = "(s.kind = 'payment' OR s.net > 0) AND t.trashed_at IS NULL AND t.gone_at IS NULL";

/**
 * Rows `s` that may be a way to even things out, with no payment behind them
 * (roommates who do not pay the same rent): the user is owed all they put in,
 * or several people paid and the file cannot say.
 */
export const CAN_BE_BACK_SQL = "(s.kind = 'expense' AND s.net > 0 AND (s.paid IS NULL OR s.paid <= s.net))";

const shiftDay = (date: IsoDate, days: number): IsoDate => toIsoDate(dayNumber(date) + days);

interface Expense extends PaidExpense {
  id: number;
  accountId: number;
  group: string;
  date: IsoDate;
  description: string;
  cost: number;
  category: string;
  /** JSON of `SharedPerson[]`. */
  people: string;
  matching: SharedMatchState["matching"];
  moneyBack: number;
  backRule: number;
  categoryId: number | null;
  bankId: number | null;
  rate: number | null;
}

const EXPENSES = `SELECT t.id, t.account_id AS accountId, a.name AS "group", t.date, t.description, s.kind, s.currency, s.cost, s.net, s.paid, s.category, s.people,
    s.matching, s.money_back AS moneyBack, s.back_rule AS backRule, t.category_id AS categoryId, l.bank_id AS bankId, COALESCE(c.rate, c.auto_rate) AS rate
  FROM shared_expenses s JOIN transactions t ON t.id = s.transaction_id JOIN accounts a ON a.id = t.account_id
    LEFT JOIN shared_links l ON l.shared_id = t.id
    LEFT JOIN shared_currencies c ON c.account_id = t.account_id AND c.currency = s.currency
  WHERE ${MINE_SQL}`;

type StoredPayment = Omit<SharedPayment, "exact" | "matchedTo"> & { toId: number | null; toDescription: string };

const PAYMENTS = `SELECT b.id, b.account_id AS accountId, b.date, b.description, b.amount, b.original_amount AS originalAmount,
    b.original_currency AS originalCurrency, COALESCE(b.moved_to, b.date) AS shownOn, b.category_id AS categoryId, b.category_source AS categorySource, l.shared_id AS toId, m.description AS toDescription
  FROM transactions b JOIN accounts a ON a.id = b.account_id
    LEFT JOIN shared_links l ON l.bank_id = b.id
    LEFT JOIN transactions m ON m.id = l.shared_id`;

// ---- What the screen shows ----

export function sharedItems(db: Db): SharedItem[] {
  const expenses = db.prepare(`${EXPENSES} ORDER BY t.date DESC, t.id DESC`).all() as unknown as Expense[];
  const suggested = new Map(suggestedMatches(db).map((p) => [p.id, p.bankId]));
  const payment = db.prepare(`${PAYMENTS} WHERE b.id = ?`);
  const alike = new Map<string, number>();
  const ruled = new Set(expenses.filter((e) => e.backRule === 1).map(nameKey));
  for (const e of expenses) if (isOpenBack(e)) alike.set(nameKey(e), (alike.get(nameKey(e)) ?? 0) + 1);
  return byMatch(db, expenses, suggested).map((e) => {
    const bankId = e.bankId ?? suggested.get(e.id);
    return {
      id: e.id,
      accountId: e.accountId,
      group: e.group,
      kind: e.kind,
      date: e.date,
      description: e.description,
      category: e.category,
      people: JSON.parse(e.people) as SharedPerson[],
      currency: e.currency,
      money: moneyOf(e),
      cost: e.cost,
      share: e.kind === "expense" && e.paid !== null ? Math.max(0, e.paid - e.net) : null,
      owed: e.kind === "expense" ? e.net : null,
      cash: e.bankId === null ? cashAmount(e) : null,
      moneyBack: e.moneyBack === 1,
      backRule: ruled.has(nameKey(e)),
      alike: isOpenBack(e) ? (alike.get(nameKey(e)) as number) : 0,
      categoryId: e.categoryId,
      state: e.bankId !== null ? "matched" : e.matching === "own" ? "out" : "open",
      payment: bankId === undefined ? null : toPayment(e, payment.get(bankId) as unknown as StoredPayment),
    };
  });
}

/** The best matches first: the suggestions, then by the nearest free payment in amount and days. */
function byMatch(db: Db, expenses: Expense[], suggested: Map<number, number>): Expense[] {
  const free = db.prepare(`${PAYMENTS} WHERE ${PAYMENT_SQL} AND l.shared_id IS NULL`).all() as unknown as StoredPayment[];
  const best = (e: Expense): number => {
    if (suggested.has(e.id)) return -1;
    if (e.bankId !== null || e.matching === "own") return 0;
    // Its amount is not known, so nearness in days says little.
    if (moneyOf(e) === null) return Infinity;
    return Math.min(...free.filter((p) => daysApart(p.date, e.date) <= NEAR_DAYS && fits(e, p)).map((p) => scoreOf(e, p)));
  };
  const scored = expenses.map((e) => ({ e, score: best(e) }));
  return scored.sort((a, b) => (a.score === b.score ? 0 : a.score - b.score)).map((x) => x.e);
}

const nameKey = (e: Expense): string => JSON.stringify([e.accountId, e.description]);

/** The same as CAN_BE_BACK_SQL, for one the user has not answered. */
const isOpenBack = (e: Expense): boolean =>
  e.kind === "expense" && e.net > 0 && (e.paid === null || e.paid <= e.net) && e.bankId === null && e.matching !== "own";

/**
 * The payments an expense can be. With nothing asked for, those from around
 * then; a search or a category looks at every date. A category means it and
 * everything under it; null is uncategorized. A long list is cut after sorting,
 * but its own payment and those of the same amount always stay.
 */
export function sharedCandidates(
  db: Db,
  id: number,
  { search = "", categoryIds = [], sort = "match" }: { search?: string; categoryIds?: (number | null)[]; sort?: PaymentSort } = {},
): SharedPayment[] {
  check(typeof search === "string" && PAYMENT_SORTS.includes(sort));
  check(Array.isArray(categoryIds) && categoryIds.every((c) => c === null || isId(c)));
  const expense = expenseOf(db, id);
  const text = search.trim();
  const rows = text === "" && categoryIds.length === 0 ? near(db, expense) : found(db, text, categoryIds);
  return rows
    .filter((p) => fits(expense, p))
    .map((row) => ({ row, score: row.toId === id ? -1 : scoreOf(expense, row) }))
    .sort((a, b) => (a.score === b.score ? 0 : a.score - b.score))
    .map((c) => toPayment(expense, c.row))
    .sort(ORDER[sort](expense))
    .filter((p, i) => i < MOST_CANDIDATES || p.exact || p.matchedTo?.id === id);
}

/** Ties stay in order of match. */
const ORDER: Record<PaymentSort, (e: Expense) => (a: SharedPayment, b: SharedPayment) => number> = {
  match: () => () => 0,
  closest: (e) => (a, b) => daysApart(a.date, e.date) - daysApart(b.date, e.date),
  newest: () => (a, b) => b.date.localeCompare(a.date),
  oldest: () => (a, b) => a.date.localeCompare(b.date),
  largest: () => (a, b) => Math.abs(b.amount) - Math.abs(a.amount),
  name: () => (a, b) => a.description.localeCompare(b.description, "he"),
};

function near(db: Db, expense: Expense): StoredPayment[] {
  return db
    .prepare(`${PAYMENTS} WHERE ${PAYMENT_SQL} AND (b.date BETWEEN ? AND ? OR l.shared_id = ?)`)
    .all(shiftDay(expense.date, -NEAR_DAYS), shiftDay(expense.date, NEAR_DAYS), expense.id) as unknown as StoredPayment[];
}

/** By the row's words, or its amount ("90" finds 90.00), and by category. No text finds all. */
function found(db: Db, text: string, categoryIds: (number | null)[]): StoredPayment[] {
  const like = `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
  const number = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.replaceAll(",", ""));
  const amount = number ? Number(number[1]) * 100 + Number((number[2] ?? "").padEnd(2, "0")) : null;
  const rows = db
    .prepare(
      `${PAYMENTS} WHERE ${PAYMENT_SQL} AND (b.description LIKE ?1 ESCAPE '\\' OR b.memo LIKE ?1 ESCAPE '\\'
         OR b.note LIKE ?1 ESCAPE '\\' OR ABS(b.amount) = ?2)`,
    )
    .all(like, amount) as unknown as StoredPayment[];
  if (categoryIds.length === 0) return rows;
  const wanted = withThoseUnder(db, categoryIds);
  return rows.filter((p) => wanted.has(p.categoryId));
}

/** The categories asked for and every one inside them. */
function withThoseUnder(db: Db, ids: (number | null)[]): Set<number | null> {
  const under = db.prepare(
    `WITH RECURSIVE tree(id) AS (VALUES (?) UNION SELECT c.id FROM categories c JOIN tree ON c.parent_id = tree.id) SELECT id FROM tree`,
  );
  return new Set(ids.flatMap((id) => (id === null ? [null] : (under.all(id) as { id: number }[]).map((c) => c.id))));
}

/** The money that moved, in the expense's currency: below zero is out. Null when several people paid. */
function moneyOf(e: PaidExpense): number | null {
  if (e.kind === "payment") return -e.net;
  return e.paid === null ? null : -e.paid;
}

/** The payment's money in the expense's own currency, when it has it. */
function inCurrencyOf(e: PaidExpense, p: StoredPayment): number | null {
  if (e.currency === "ILS") return p.amount;
  return p.originalCurrency === e.currency ? p.originalAmount : null;
}

/** Money the right way, and the share can be worked out from it. */
function fits(e: PaidExpense, p: StoredPayment): boolean {
  const moneyIn = e.kind === "payment" && e.net < 0;
  const money: Agorot = p.amount || (p.originalAmount ?? 0);
  return (moneyIn ? money > 0 : money < 0) && countedOf(e, p) !== null;
}

/** Lower is likelier. The same money always comes first; after it, ten days weigh as much as a tenth of the amount. */
function scoreOf(e: Expense, p: StoredPayment): number {
  const gap = distance(e, p);
  const days = daysApart(p.date, e.date);
  return gap === 0 && moneyOf(e) !== null ? days / 100_000 : 1 + gap + days / 100;
}

/** 0 is the same money; Infinity when the two cannot be compared. */
function distance(e: Expense, p: StoredPayment): number {
  const money = moneyOf(e);
  if (money === null) return 0;
  const size = Math.abs(money);
  const own = inCurrencyOf(e, p);
  if (own !== null) return Math.abs(Math.abs(own) - size) / size;
  const shekels = e.rate === null ? null : (size * e.rate) / RATE_ONE;
  // Never 0: a rate only comes close.
  return shekels ? 0.001 + Math.abs(Math.abs(p.amount) - shekels) / shekels : Infinity;
}

function toPayment(e: PaidExpense, { toId, toDescription, ...p }: StoredPayment): SharedPayment {
  return {
    ...p,
    exact: moneyOf(e) !== null && inCurrencyOf(e, { ...p, toId, toDescription }) === moneyOf(e),
    matchedTo: toId === null ? null : { id: toId, description: toDescription },
  };
}

function expenseOf(db: Db, id: number): Expense {
  check(isId(id));
  const row = db.prepare(`${EXPENSES} AND t.id = ?`).get(id) as unknown as Expense | undefined;
  check(row !== undefined);
  return row;
}

// ---- What the user decides ----

type Before = { before: SharedMatchState[] };

/**
 * "This is the payment", for one expense or for every suggestion the user saw.
 * All or none. A payment that was matched to another expense moves, and that
 * one waits again.
 */
export function matchShared(db: Db, pairs: SharedPair[]): Before {
  return transaction(db, () => matchInTransaction(db, pairs));
}

function matchInTransaction(db: Db, pairs: SharedPair[]): Before {
  check(Array.isArray(pairs) && pairs.length > 0 && pairs.every((p) => typeof p === "object" && p !== null && isId(p.id) && isId(p.bankId)));
  check(new Set(pairs.map((p) => p.id)).size === pairs.length && new Set(pairs.map((p) => p.bankId)).size === pairs.length);
  const holder = db.prepare("SELECT shared_id FROM shared_links WHERE bank_id = ?");
  const losing = pairs.flatMap((p) => (holder.get(p.bankId) as { shared_id: number } | undefined)?.shared_id ?? []);
  const before = statesOf(db, [...pairs.map((p) => p.id), ...losing]);
  const payment = db.prepare(`${PAYMENTS} WHERE b.id = ? AND ${PAYMENT_SQL}`);
  for (const { id, bankId } of pairs) {
    const row = payment.get(bankId) as unknown as StoredPayment | undefined;
    check(row !== undefined && fits(expenseOf(db, id), row));
  }
  for (const p of pairs) save(db, { ...p, matching: "auto", moneyBack: false, backRule: false });
  settleShared(db);
  return { before };
}

/** What moved, in shekels; null when the file or a missing rate cannot say. */
function cashAmount(e: Expense): Agorot | null {
  const money = moneyOf(e);
  const shekels = money === null || e.currency === "ILS" ? money : toShekels(money, e.rate);
  return shekels || null;
}

/**
 * "I paid it in cash": a cash transaction of what was paid that day, matched to
 * the expense, so it counts as the user's share. One step, and one Undo.
 */
export function addSharedCash(db: Db, id: number, now = new Date()): Before & { added: number } {
  return transaction(db, () => {
    const expense = expenseOf(db, id);
    const amount = cashAmount(expense);
    check(amount !== null && expense.bankId === null);
    const categoryId = expense.kind === "expense" ? expense.categoryId : null;
    const cash = addManualInTransaction(db, { date: expense.date, amount, description: expense.description, categoryId, note: null }, now);
    return { ...matchInTransaction(db, [{ id, bankId: cash.id }]), added: cash.id };
  });
}

/** Takes a match apart: the payment counts in full and the expense waits. It is not suggested again. */
export function unmatchShared(db: Db, id: number): Before {
  return transaction(db, () => {
    check(expenseOf(db, id).bankId !== null);
    return decide(db, { id, bankId: null, matching: "ask", moneyBack: false, backRule: false });
  });
}

/** "Not in CoinLeak": the Splitwise row becomes the transaction and counts the share. False: it waits again. */
export function setSharedOwn(db: Db, id: number, own: boolean): Before {
  check(typeof own === "boolean");
  return transaction(db, () => {
    expenseOf(db, id);
    const done = decide(db, { id, bankId: null, matching: own ? "own" : "ask", moneyBack: false, backRule: false });
    // It was out of the rules' sight until now.
    if (own) applyRulesInTransaction(db, { ids: [id] });
    return done;
  });
}

/**
 * "No payment, it only evens things out": what the user is owed counts as less
 * spending in that category. `all` is the user's answer to "every one of this
 * name?": the other open ones too, and new ones in later imports (`copyMoneyBack`).
 */
export function setSharedBack(db: Db, id: number, categoryId: number, all: boolean): Before {
  check(isId(categoryId) && typeof all === "boolean");
  return transaction(db, () => {
    check(db.prepare("SELECT 1 FROM categories WHERE id = ? AND kind = 'expense'").get(categoryId) !== undefined);
    const expense = expenseOf(db, id);
    check(isOpenBack(expense));
    const ids = all ? sameName(db, expense).filter(isOpenBack).map((e) => e.id) : [id];
    const before = statesOf(db, ids);
    for (const one of ids) {
      save(db, { id: one, bankId: null, matching: "own", moneyBack: true, backRule: all });
      setCategory(db, one, categoryId);
    }
    settleShared(db);
    return { before };
  });
}

/** New ones of this name wait for the user again. Those already answered stay. */
export function endBackRule(db: Db, id: number): Before {
  return transaction(db, () => {
    const ruled = sameName(db, expenseOf(db, id)).filter((e) => e.backRule === 1);
    const before = statesOf(db, ruled.map((e) => e.id));
    for (const s of before) save(db, { ...s, backRule: false });
    return { before };
  });
}

const sameName = (db: Db, expense: Expense): Expense[] =>
  (db.prepare(EXPENSES).all() as unknown as Expense[]).filter((e) => nameKey(e) === nameKey(expense));

const setCategory = (db: Db, id: number, categoryId: number | null) =>
  db.prepare("UPDATE transactions SET category_id = ?, category_source = 'user' WHERE id = ?").run(categoryId, id);

/** A new expense is answered as the user said for every one of its name in the group, if they did. */
export function copyMoneyBack(db: Db, id: number): void {
  const rule = db
    .prepare(
      `SELECT ot.category_id AS categoryId
       FROM transactions t JOIN shared_expenses s ON s.transaction_id = t.id AND ${CAN_BE_BACK_SQL}
         JOIN transactions ot ON ot.account_id = t.account_id AND ot.description = t.description AND ot.id <> t.id
         JOIN shared_expenses o ON o.transaction_id = ot.id AND o.back_rule = 1
       WHERE t.id = ? AND ot.category_id IS NOT NULL ORDER BY ot.date DESC, ot.id DESC LIMIT 1`,
    )
    .get(id) as { categoryId: number } | undefined;
  if (rule === undefined) return;
  save(db, { id, bankId: null, matching: "own", moneyBack: true, backRule: true });
  setCategory(db, id, rule.categoryId);
}

/** Undo: puts every named row back as it was, and takes out the cash transaction `addSharedCash` made. */
export function restoreSharedMatches(db: Db, states: SharedMatchState[], added: number | null = null): null {
  check(added === null || isId(added));
  check(Array.isArray(states) && states.every(isState));
  return transaction(db, () => {
    // All let go first, since a payment may go from one of them to another.
    for (const s of states) save(db, { ...s, bankId: null });
    const known = db.prepare("SELECT 1 FROM transactions WHERE id = ?");
    for (const s of states) if (s.bankId === null || known.get(s.bankId) !== undefined) save(db, s);
    if (added !== null) db.prepare("DELETE FROM transactions WHERE id = ? AND source = 'manual'").run(added);
    settleShared(db);
    return null;
  });
}

function decide(db: Db, next: SharedMatchState): Before {
  const before = statesOf(db, [next.id]);
  save(db, next);
  settleShared(db);
  return { before };
}

function save(db: Db, { id, bankId, matching, moneyBack, backRule }: SharedMatchState): void {
  db.prepare("DELETE FROM shared_links WHERE shared_id = ? OR bank_id = ?").run(id, bankId);
  db.prepare("UPDATE shared_expenses SET matching = ?, money_back = ?, back_rule = ? WHERE transaction_id = ?").run(matching, Number(moneyBack), Number(backRule), id);
  // `settleShared` fills in what it counts as.
  if (bankId !== null) db.prepare("INSERT INTO shared_links (bank_id, shared_id, counted) VALUES (?, ?, 0)").run(bankId, id);
}

function statesOf(db: Db, ids: number[]): SharedMatchState[] {
  const rows = db
    .prepare(
      `SELECT s.transaction_id AS id, l.bank_id AS bankId, s.matching, s.money_back AS moneyBack, s.back_rule AS backRule
       FROM shared_expenses s LEFT JOIN shared_links l ON l.shared_id = s.transaction_id
       WHERE s.transaction_id IN (SELECT value FROM json_each(?)) ORDER BY id`,
    )
    .all(JSON.stringify(ids)) as unknown as (Omit<SharedMatchState, "moneyBack" | "backRule"> & { moneyBack: number; backRule: number })[];
  return rows.map((r) => ({ ...r, moneyBack: r.moneyBack === 1, backRule: r.backRule === 1 }));
}

function isState(value: unknown): value is SharedMatchState {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Partial<SharedMatchState>;
  return isId(s.id) && typeof s.moneyBack === "boolean" && typeof s.backRule === "boolean" && (s.bankId === null || isId(s.bankId)) && (s.matching === "auto" || s.matching === "ask" || s.matching === "own");
}
