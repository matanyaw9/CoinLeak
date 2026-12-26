// What the user decides about a Splitwise expense they paid (spec 65): which
// payment it is, that a match is wrong, or that the payment is not in CoinLeak.

import type { IsoDate, TransactionRow } from "@shared/types";
import { transaction, type Db } from "../db";
import { dayNumber, daysApart, toIsoDate } from "../ledger/dates";
import { listTransactions } from "../ledger/queries";
import { countedOf, FREE_PAYMENT_SQL, RATE_ONE, settleShared, type PaidExpense, type Payment } from "../ledger/shared-match";
import { check, isId } from "../ledger/validate";

/** How far from the expense a payment is offered. */
const NEAR_DAYS = 45;
const MOST_CANDIDATES = 40;

const shiftDay = (date: IsoDate, days: number): IsoDate => toIsoDate(dayNumber(date) + days);

interface Expense extends PaidExpense {
  date: IsoDate;
  rate: number | null;
}

/** Payments this expense or settle-up can be, the likeliest first: nearest in amount, then in days. */
export function sharedCandidates(db: Db, id: number): TransactionRow[] {
  const expense = expenseOf(db, id);
  const free = new Set(freePayments(db, expense).map((p) => p.id));
  const size = expense.kind === "payment" ? Math.abs(expense.net) : expense.paid;
  const distance = (row: TransactionRow): number => {
    if (size === null) return 0;
    if (row.originalCurrency === expense.currency && row.originalAmount !== null) return Math.abs(Math.abs(row.originalAmount) - size) / size;
    const shekels = expense.currency === "ILS" ? size : expense.rate && (size * expense.rate) / RATE_ONE;
    // Without a rate a foreign amount says nothing about shekels: after every row it can be compared with.
    return shekels ? Math.abs(Math.abs(row.amount) - shekels) / shekels : Infinity;
  };
  const days = (row: TransactionRow): number => daysApart(row.date, expense.date);
  return listTransactions(db, { from: shiftDay(expense.date, -NEAR_DAYS), to: shiftDay(expense.date, NEAR_DAYS) })
    .filter((row) => free.has(row.id))
    .map((row) => ({ row, distance: distance(row) }))
    .sort((a, b) => (a.distance === b.distance ? 0 : a.distance - b.distance) || days(a.row) - days(b.row))
    .slice(0, MOST_CANDIDATES)
    .map((c) => c.row);
}

/** "This is the payment." Undo is `unlinkShared`. */
export function linkShared(db: Db, id: number, bankId: number): null {
  check(isId(bankId));
  return transaction(db, () => {
    const expense = expenseOf(db, id);
    check(freePayments(db, expense).some((p) => p.id === bankId));
    db.prepare("INSERT INTO shared_links (bank_id, shared_id, counted) VALUES (?, ?, 0)").run(bankId, id);
    // If this payment ever goes, CoinLeak may look for another.
    setMatching(db, id, "auto");
    settleShared(db);
    return null;
  });
}

/** Takes a match apart: the payment counts in full again and the expense asks. It is never matched again by itself. */
export function unlinkShared(db: Db, bankId: number): { sharedId: number } {
  check(isId(bankId));
  return transaction(db, () => {
    const link = db.prepare("SELECT shared_id FROM shared_links WHERE bank_id = ?").get(bankId) as { shared_id: number } | undefined;
    check(link !== undefined);
    db.prepare("DELETE FROM shared_links WHERE bank_id = ?").run(bankId);
    setMatching(db, link.shared_id, "ask");
    settleShared(db);
    return { sharedId: link.shared_id };
  });
}

/** "It is not in CoinLeak": the user's share counts on the Splitwise row itself. False asks again. */
export function setSharedOwn(db: Db, id: number, own: boolean): null {
  check(typeof own === "boolean");
  return transaction(db, () => {
    const expense = expenseOf(db, id);
    check(expense.kind === "expense" && expense.paid !== null);
    setMatching(db, id, own ? "own" : "ask");
    settleShared(db);
    return null;
  });
}

function setMatching(db: Db, id: number, matching: "auto" | "ask" | "own"): void {
  db.prepare("UPDATE shared_expenses SET matching = ? WHERE transaction_id = ?").run(matching, id);
}

/** A settle-up, or an expense the user paid, that has no payment yet. */
function expenseOf(db: Db, id: number): Expense {
  check(isId(id));
  const row = db
    .prepare(
      `SELECT t.date, s.kind, s.currency, s.net, s.paid, COALESCE(c.rate, c.auto_rate) AS rate
       FROM shared_expenses s JOIN transactions t ON t.id = s.transaction_id
         LEFT JOIN shared_currencies c ON c.account_id = t.account_id AND c.currency = s.currency
       WHERE t.id = ? AND t.trashed_at IS NULL AND t.gone_at IS NULL AND (s.kind = 'payment' OR s.net > 0)
         AND t.id NOT IN (SELECT shared_id FROM shared_links)`,
    )
    .get(id) as Expense | undefined;
  check(row !== undefined);
  return row;
}

/** Money the right way, near the expense, whose share can be worked out. */
function freePayments(db: Db, expense: Expense): (Payment & { id: number })[] {
  const moneyIn = expense.kind === "payment" && expense.net < 0;
  const rows = db
    .prepare(
      `SELECT b.id, b.amount, b.original_amount AS originalAmount, b.original_currency AS originalCurrency
       FROM transactions b JOIN accounts a ON a.id = b.account_id
       WHERE ${FREE_PAYMENT_SQL} AND b.date BETWEEN ? AND ?`,
    )
    .all(shiftDay(expense.date, -NEAR_DAYS), shiftDay(expense.date, NEAR_DAYS)) as unknown as (Payment & { id: number })[];
  return rows.filter((p) => {
    const money = p.amount || (p.originalAmount ?? 0);
    return (moneyIn ? money > 0 : money < 0) && countedOf(expense, p) !== null;
  });
}
