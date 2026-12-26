// What a match between a Splitwise expense and the bank, card or cash row that
// paid it means (spec 65): the row counts as the user's share, or as nothing for
// a settle-up. `settleShared` runs after every change to the rows. It never makes a match:
// `suggestedMatches` only offers, and the user decides (import/shared-links.ts).

import type { Agorot } from "@shared/types";
import type { Db } from "../db";

const SHEKEL = "ILS";
/** A rate is kept in ten-thousandths. */
export const RATE_ONE = 10_000;

/** People write an expense down late, or a card reports it a little after. */
const EXPENSE_DAYS = { before: 14, after: 3 };
const SETTLE_UP_DAYS = { before: 7, after: 7 };
/** A currency's rate is taken from purchases this close to the group's expenses in it. */
const RATE_DAYS = 14;

/** A live row of money `b` on a bank, card or cash account `a` that counts. */
export const PAYMENT_SQL = `a.kind IN ('bank', 'card', 'cash') AND b.trashed_at IS NULL
  AND (b.gone_at IS NULL OR b.gone_counted = 1) AND b.excluded = 0 AND b.internal = 0`;

/** Matches that ended, rates and amounts, from what is stored now. Inside a transaction. */
export function settleShared(db: Db): void {
  if (db.prepare("SELECT 1 FROM shared_groups LIMIT 1").get() === undefined) return;
  dropDeadMatches(db);
  saveCounted(db);
  saveAutoRates(db);
  saveAmounts(db);
}

/** A side that is gone frees the other one. A trashed payment keeps its match, so its expense stays away too. */
function dropDeadMatches(db: Db): void {
  db.exec(`DELETE FROM shared_links WHERE
    bank_id IN (SELECT id FROM transactions WHERE gone_at IS NOT NULL AND gone_counted = 0)
    OR shared_id IN (SELECT id FROM transactions WHERE gone_at IS NOT NULL OR trashed_at IS NOT NULL)
    OR shared_id IN (SELECT transaction_id FROM shared_expenses WHERE kind = 'expense' AND net <= 0)`);
}

export interface SharedPair {
  /** The Splitwise row. */
  id: number;
  /** The bank, card or cash row that paid it. */
  bankId: number;
}

/**
 * The clear ones: the expense fits one free payment, and that payment fits no
 * other expense. Not when several people paid: that is often no payment at all.
 * Saves nothing.
 */
export function suggestedMatches(db: Db): SharedPair[] {
  const pairs = db
    .prepare(
      `WITH wanted AS (
         SELECT t.id, t.date, s.currency,
           CASE s.kind WHEN 'payment' THEN -s.net ELSE -s.paid END AS money,
           CASE s.kind WHEN 'payment' THEN ${SETTLE_UP_DAYS.before} ELSE ${EXPENSE_DAYS.before} END AS before,
           CASE s.kind WHEN 'payment' THEN ${SETTLE_UP_DAYS.after} ELSE ${EXPENSE_DAYS.after} END AS after
         FROM shared_expenses s JOIN transactions t ON t.id = s.transaction_id
         WHERE s.matching = 'auto' AND t.trashed_at IS NULL AND t.gone_at IS NULL
           AND (s.kind = 'payment' OR (s.net > 0 AND s.paid = s.cost))
           AND t.id NOT IN (SELECT shared_id FROM shared_links)
       )
       SELECT w.id, b.id AS bankId
       FROM wanted w JOIN transactions b
         ON b.date BETWEEN date(w.date, '-' || w.before || ' days') AND date(w.date, '+' || w.after || ' days')
         AND ((w.currency = '${SHEKEL}' AND b.amount = w.money)
           OR (w.currency <> '${SHEKEL}' AND b.original_currency = w.currency AND b.original_amount = w.money))
         JOIN accounts a ON a.id = b.account_id
       WHERE ${PAYMENT_SQL} AND b.id NOT IN (SELECT bank_id FROM shared_links) AND b.possible_card_bill = 0 AND COALESCE(b.installment_total, 1) = 1
       ORDER BY w.id, b.id`,
    )
    .all() as unknown as SharedPair[];
  const times = new Map<string, number>();
  const count = (key: string) => times.set(key, (times.get(key) ?? 0) + 1);
  for (const p of pairs) {
    count(`shared ${p.id}`);
    count(`bank ${p.bankId}`);
  }
  return pairs.filter((p) => times.get(`shared ${p.id}`) === 1 && times.get(`bank ${p.bankId}`) === 1);
}

export interface Payment {
  amount: Agorot;
  originalAmount: number | null;
  originalCurrency: string | null;
}

export interface PaidExpense {
  kind: "expense" | "payment";
  currency: string;
  net: number;
  paid: number | null;
}

/**
 * What a payment counts as once matched, or null when the share cannot be
 * known. The share is a part of what was paid, so a card's own shekels for a
 * foreign expense are split the same way and no rate is needed.
 */
export function countedOf(expense: PaidExpense, payment: Payment): Agorot | null {
  if (expense.kind === "payment") return 0;
  const inItsCurrency =
    expense.currency === SHEKEL ? payment.amount : payment.originalCurrency === expense.currency ? payment.originalAmount : null;
  // With several payers the file does not say what the user paid; their payment does.
  const paid = expense.paid ?? (inItsCurrency === null ? null : Math.abs(inItsCurrency));
  if (paid === null || paid === 0) return null;
  const share = Math.min(paid, Math.max(0, paid - expense.net));
  const counted = Math.round((Math.abs(payment.amount) * share) / paid);
  return counted === 0 ? 0 : -counted;
}

/** Again each time: a pending charge may settle at another amount, an expense may be edited. */
function saveCounted(db: Db): void {
  const rows = db
    .prepare(
      `SELECT l.bank_id AS bankId, l.counted, s.kind, s.currency, s.net, s.paid,
         b.amount, b.original_amount AS originalAmount, b.original_currency AS originalCurrency
       FROM shared_links l JOIN shared_expenses s ON s.transaction_id = l.shared_id JOIN transactions b ON b.id = l.bank_id`,
    )
    .all() as unknown as (PaidExpense & Payment & { bankId: number; counted: Agorot })[];
  const save = db.prepare("UPDATE shared_links SET counted = ? WHERE bank_id = ?");
  for (const r of rows) {
    const counted = countedOf(r, r) ?? r.amount;
    if (counted !== r.counted) save.run(counted, r.bankId);
  }
}

/** The user's own purchases in each currency around the group's dates say what it cost them. */
function saveAutoRates(db: Db): void {
  const currencies = db
    .prepare(
      `SELECT c.account_id, c.currency, c.auto_rate, MIN(t.date) AS first, MAX(t.date) AS last
       FROM shared_currencies c JOIN transactions t ON t.account_id = c.account_id
         JOIN shared_expenses s ON s.transaction_id = t.id AND s.currency = c.currency
       WHERE c.currency <> '${SHEKEL}' GROUP BY c.account_id, c.currency`,
    )
    .all() as { account_id: number; currency: string; auto_rate: number | null; first: string; last: string }[];
  const save = db.prepare("UPDATE shared_currencies SET auto_rate = ? WHERE account_id = ? AND currency = ?");
  for (const c of currencies) {
    const rate = autoRate(db, c.currency, c.first, c.last);
    if (rate !== c.auto_rate) save.run(rate, c.account_id, c.currency);
  }
}

/** Shekels paid for each unit bought, over every purchase in the currency near those days; null with none. */
export function autoRate(db: Db, currency: string, first: string, last: string): number | null {
  const sum = db
    .prepare(
      `SELECT SUM(-b.amount) AS shekels, SUM(-b.original_amount) AS units
       FROM transactions b JOIN accounts a ON a.id = b.account_id
       WHERE a.kind IN ('bank', 'card') AND b.trashed_at IS NULL AND b.gone_at IS NULL
         AND b.original_currency = ? AND b.amount < 0 AND b.original_amount < 0 AND COALESCE(b.installment_total, 1) = 1
         AND b.date BETWEEN date(?, '-${RATE_DAYS} days') AND date(?, '+${RATE_DAYS} days')`,
    )
    .get(currency, first, last) as { shekels: number | null; units: number | null };
  if (!sum.shekels || !sum.units) return null;
  return Math.round((sum.shekels * RATE_ONE) / sum.units) || null;
}

/**
 * Each shared row's amount: minus the user's share, the money that moved for a
 * settle-up, or what the user is owed when it is money back. A foreign row without a rate is 0 with its own currency
 * beside it, as a card's foreign purchase is before the bank knows the
 * shekels. Settle-ups do not count, nor what waits for its payment or has no known share.
 */
function saveAmounts(db: Db): void {
  const rows = db
    .prepare(
      `SELECT t.id, t.amount, t.original_amount, t.original_currency, t.internal, s.kind, s.net, s.paid, s.matching, s.money_back AS moneyBack, s.currency,
         COALESCE(c.rate, c.auto_rate) AS rate
       FROM shared_expenses s JOIN transactions t ON t.id = s.transaction_id
         LEFT JOIN shared_currencies c ON c.account_id = t.account_id AND c.currency = s.currency`,
    )
    .all() as unknown as {
    id: number;
    amount: Agorot;
    original_amount: number | null;
    original_currency: string | null;
    internal: number;
    kind: "expense" | "payment";
    net: number;
    paid: number | null;
    matching: string;
    moneyBack: number;
    currency: string;
    rate: number | null;
  }[];
  const save = db.prepare("UPDATE transactions SET amount = ?, original_amount = ?, original_currency = ?, internal = ? WHERE id = ?");
  for (const r of rows) {
    const mine = ownAmount(r);
    const foreign = r.currency !== SHEKEL;
    const amount = foreign ? toShekels(mine, r.rate) : mine;
    const original = foreign ? mine : null;
    const currency = foreign ? r.currency : null;
    const internal = r.kind === "payment" || (r.net > 0 && (r.matching !== "own" || (r.paid === null && !r.moneyBack))) ? 1 : 0;
    if (r.amount === amount && r.original_amount === original && r.original_currency === currency && r.internal === internal) continue;
    save.run(amount, original, currency, internal, r.id);
  }
}

/** In the expense's own currency. With several payers the user's share is not known, so 0. */
function ownAmount({ kind, net, paid, moneyBack }: Pick<PaidExpense, "kind" | "net" | "paid"> & { moneyBack: number }): number {
  if (kind === "payment") return -net;
  if (net <= 0 || moneyBack) return net;
  return paid === null ? 0 : Math.min(0, net - paid);
}

/** Rounded away from zero at the half, the same for money in and out. */
export function toShekels(net: number, rate: number | null): Agorot {
  if (rate === null) return 0;
  const size = Math.round((Math.abs(net) * rate) / RATE_ONE);
  return net < 0 && size > 0 ? -size : size;
}
