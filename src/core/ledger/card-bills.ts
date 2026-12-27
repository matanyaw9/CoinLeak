// Card bills: a bank line that pays a tracked card is `internal`, because the
// card's own rows are the spending. A card-looking line that matches nothing
// stays spending with the `possible_card_bill` flag. Matching styles follow
// Pocket's REQUIREMENTS section 6 (debit 1:1, credit cycle sum). Gone rows
// take no part: the bank no longer reports them, so they paid nothing.
// Trashed rows take no part either, and their own state is left as it is.
// A line naming one synced card's last 4 digits pays it even when sums differ (spec 32).
// Spec 61: one bill for several cards, Discount's temporary line, why a line did not pair.

import type { Agorot, CardBillReason, CardBillState, CardMode, IsoDate, ProviderId } from "@shared/types";
import { transaction, type Db } from "../db";
import { getCardBillMatcherVersion, setCardBillMatcherVersion } from "../settings";
import { companyOf, isTemporaryCardLine, last4, readCardLine, standaloneNumbers, type CardLine } from "./card-patterns";
import { isCashWithdrawal } from "./cash-patterns";
import { daysApart, isIsoDate, israelMonth } from "./dates";
import { LEDGER_SQL } from "./flow";
import { settleShared } from "./shared-match";
import { assertIds, check, isId } from "./validate";

/** A credit cycle's bank line is this close to its billing day. */
export const MATCH_WINDOW_DAYS = 3;
/** One purchase's bank line can come later: weekends and holidays push it. */
export const DEBIT_WINDOW_DAYS = 7;
/** Raise it when a matcher change should fix rows already in a file, once (`upgradeCardBills`). */
export const CARD_BILL_MATCHER_VERSION = 2;

type Style = CardMode;
type Bit = 0 | 1;

interface CardAccount {
  id: number;
  provider: ProviderId;
  last4: string | null;
  mode: CardMode;
}

interface CardRow {
  id: number;
  accountId: number;
  amount: number;
  /** The day the row hits the bank: processed date, else purchase date. */
  billDate: IsoDate;
  /** The purchase day: a Direct (debit) card's bank line can follow it, whatever billing date the card company reports. */
  date: IsoDate;
  /** A completed row with a processed date, so `billDate` is a real billing day. Cal gives pending rows one too. */
  billed: Bit;
}

interface MatchState {
  internal: Bit;
  possible_card_bill: Bit;
  card_bill_account_id: number | null;
  card_bill_style: Style | null;
  card_bill_txn_id: number | null;
  card_bill_date: IsoDate | null;
}

interface BankLine extends MatchState {
  id: number;
  date: IsoDate;
  amount: number;
  description: string;
  excluded: Bit;
  internal_by_user: Bit;
}

/** A bank line the matcher may decide. */
interface OpenLine {
  line: BankLine;
  info: CardLine | null;
  /** Discount's temporary line, matched after every other line. */
  temporary: boolean;
}

interface Match {
  rows: CardRow[];
  billDate: IsoDate;
}

interface Candidate extends Match {
  line: BankLine;
  card: CardAccount;
  style: Style;
  days: number;
  numbered: boolean;
}

const PLAIN: MatchState = {
  internal: 0,
  possible_card_bill: 0,
  card_bill_account_id: null,
  card_bill_style: null,
  card_bill_txn_id: null,
  card_bill_date: null,
};
const FLAGGED: MatchState = { ...PLAIN, possible_card_bill: 1 };
const STATE_KEYS = Object.keys(PLAIN) as (keyof MatchState)[];

export interface CardBillStats {
  matched: number;
  flagged: number;
  changed: number;
}

/** Recomputes every automatic card-bill decision. Safe to run any time. */
export function recomputeCardBills(db: Db): CardBillStats {
  return transaction(db, () => applyCardBills(db));
}

/**
 * Same as `recomputeCardBills`, for callers already inside a transaction.
 * `keepMarks` leaves a line that is a card bill now as one (the upgrade).
 */
export function applyCardBills(db: Db, { keepMarks = false } = {}): CardBillStats {
  const cards = loadCards(db);
  const lines = loadBankLines(db);
  const plan = planCardBills(cards, loadCardRows(db), lines, loadWallet(db));
  const update = db.prepare(
    `UPDATE transactions SET internal = ?, possible_card_bill = ?, card_bill_account_id = ?,
       card_bill_style = ?, card_bill_txn_id = ?, card_bill_date = ? WHERE id = ?`,
  );
  const stats: CardBillStats = { matched: 0, flagged: 0, changed: 0 };
  for (const line of lines) {
    const planned = plan.get(line.id);
    if (!planned) continue;
    const next = keepMarks && line.internal === 1 && planned.internal === 0 ? line : planned;
    stats.matched += next.internal;
    stats.flagged += next.possible_card_bill;
    if (STATE_KEYS.every((k) => line[k] === next[k])) continue;
    update.run(...STATE_KEYS.map((k) => next[k]), line.id);
    stats.changed++;
  }
  // Every change to the rows ends here, so Splitwise expenses look for their payments again (spec 65).
  settleShared(db);
  return stats;
}

/**
 * Decides the state of every bank line the matcher may touch. Lines the
 * user excluded or set by hand are left out, but their existing matches
 * still use up card rows. Pass 1 tries each card's own style, then one bill
 * for several cards, pass 2 the other style on what is left. Within a step
 * the strongest pairing wins (`strongestFirst`). Discount's temporary lines
 * go through the same steps after every other line.
 * Spec 20: a line no card took that looks like an ATM withdrawal, from the
 * wallet's first month on, is money moved into the cash wallet.
 */
function planCardBills(
  cards: CardAccount[],
  cardRows: CardRow[],
  lines: BankLine[],
  wallet: Wallet | null,
): Map<number, MatchState> {
  const rowsByCard = groupBy(cardRows, (r) => r.accountId);
  const consumed = new Set(lines.filter(isProtected).flatMap((l) => paidRowIds(l, cards, rowsByCard)));
  const open: OpenLine[] = lines
    .filter((l) => !isProtected(l))
    .map((line) => ({ line, info: readCardLine(line.description), temporary: isTemporaryCardLine(line.description) }));
  const decided = new Map<number, MatchState>();

  const freeRows = () =>
    new Map(cards.map((card) => [card.id, (rowsByCard.get(card.id) ?? []).filter((r) => !consumed.has(r.id))]));
  const take = (candidates: Candidate[]): void => {
    for (const c of candidates.sort(strongestFirst)) {
      if (decided.has(c.line.id) || c.rows.some((r) => consumed.has(r.id))) continue;
      for (const r of c.rows) consumed.add(r.id);
      decided.set(c.line.id, {
        internal: 1,
        possible_card_bill: 0,
        card_bill_account_id: c.card.id,
        card_bill_style: c.style,
        card_bill_txn_id: c.style === "debit" ? (c.rows[0]?.id ?? null) : null,
        card_bill_date: c.style === "credit" ? c.billDate : null,
      });
    }
  };

  // Final lines first, so a temporary line never takes the row its final line pays for.
  for (const temporary of [false, true]) {
    const group = open.filter((o) => o.temporary === temporary);
    const undecided = () => group.filter((o) => !decided.has(o.line.id));
    take(ownCandidates(group, 1, cards, freeRows()));
    take(sharedCandidates(undecided(), cards, freeRows()));
    take(ownCandidates(undecided(), 2, cards, freeRows()));
  }
  shadowTemporaryLines(lines, open, decided, cards, rowsByCard);

  const plan = new Map<number, MatchState>();
  const toWallet = (line: BankLine): boolean =>
    wallet !== null && line.date >= wallet.since && isCashWithdrawal(line.description, line.amount);
  for (const { line, info } of open) {
    const named = namedCard(line, info !== null, cards);
    const auto =
      wallet && toWallet(line)
        ? { ...PLAIN, internal: 1 as Bit, card_bill_account_id: wallet.id }
        : named
          ? billByNumber(line, named, rowsByCard.get(named.id) ?? [])
          : info
            ? FLAGGED
            : PLAIN;
    plan.set(line.id, decided.get(line.id) ?? auto);
  }
  return plan;
}

/** The user's word: the matcher leaves these lines as they are. */
function isProtected(line: BankLine): boolean {
  return line.excluded === 1 || line.internal_by_user === 1;
}

/** Each card on its own, in its own style (pass 1) or the other one (pass 2). */
function ownCandidates(open: OpenLine[], pass: 1 | 2, cards: CardAccount[], free: Map<number, CardRow[]>): Candidate[] {
  const out: Candidate[] = [];
  for (const { line, info } of open) {
    if (!info) continue;
    for (const card of eligibleCards(info, cards)) {
      const style = pass === 1 ? card.mode : otherStyle(card.mode);
      const rows = free.get(card.id) ?? [];
      const numbered = info.numbers.length > 0;
      for (const match of style === "debit" ? debitMatches(line, rows) : cycleMatches(line, rows)) {
        out.push({ ...match, line, card, style, numbered, days: daysApart(match.billDate, line.date) });
      }
    }
  }
  return out;
}

/**
 * One monthly bill for several cards of one company (spec 61): the sum of one
 * billing day across all of them, only when no single card's day fits. The
 * line is stored with the card that has the largest part of it.
 */
function sharedCandidates(open: OpenLine[], cards: CardAccount[], free: Map<number, CardRow[]>): Candidate[] {
  const out: Candidate[] = [];
  for (const { line, info } of open) {
    const sharing = info ? cardsSharingABill(info, cards) : [];
    if (sharing.length < 2) continue;
    if (sharing.some((c) => cycleMatches(line, free.get(c.id) ?? []).length > 0)) continue;
    for (const match of cycleMatches(line, sharing.flatMap((c) => free.get(c.id) ?? []))) {
      const card = largestShare(sharing, match.rows);
      out.push({ ...match, line, card, style: "credit", numbered: false, days: daysApart(match.billDate, line.date) });
    }
  }
  return out;
}

/** The cards one monthly bill can cover: a line naming a company, no card number, not a Direct line. */
function cardsSharingABill(info: CardLine, cards: CardAccount[]): CardAccount[] {
  if (info.numbers.length > 0 || info.companies.length === 0 || info.direct) return [];
  return eligibleByWording(info, cards);
}

/** `cards` come ordered by id and the sort keeps that order, so a tie goes to the lowest. */
function largestShare(cards: CardAccount[], rows: CardRow[]): CardAccount {
  const sign = Math.sign(total(rows));
  const share = (card: CardAccount): number => sign * total(rows.filter((r) => r.accountId === card.id));
  return [...cards].sort((a, b) => share(b) - share(a))[0] as CardAccount;
}

/**
 * Discount's temporary line and its final line for one purchase can both be
 * here, and only one takes the card row. The temporary one must not count
 * again (spec 61): when a same-amount card line near it took a row, it is a
 * card bill for the same card, with no row of its own. One for one.
 */
function shadowTemporaryLines(
  lines: BankLine[],
  open: OpenLine[],
  decided: Map<number, MatchState>,
  cards: CardAccount[],
  rowsByCard: Map<number, CardRow[]>,
): void {
  // The card a line took rows of, in this run or as the user left it.
  const paidCard = (l: BankLine): number | null => {
    const now = decided.get(l.id);
    if (now) return now.card_bill_account_id;
    return isProtected(l) && paidRowIds(l, cards, rowsByCard).length > 0 ? l.card_bill_account_id : null;
  };
  const finals = lines.filter(
    (l) => !isTemporaryCardLine(l.description) && readCardLine(l.description) !== null && paidCard(l) !== null,
  );
  const used = new Set<number>();
  for (const { line, temporary } of open) {
    if (!temporary || line.amount >= 0 || decided.has(line.id)) continue;
    const twin = finals
      .filter((f) => !used.has(f.id) && f.amount === line.amount && daysApart(f.date, line.date) <= DEBIT_WINDOW_DAYS)
      .sort((a, b) => daysApart(a.date, line.date) - daysApart(b.date, line.date) || a.id - b.id)[0];
    if (!twin) continue;
    used.add(twin.id);
    decided.set(line.id, { ...PLAIN, internal: 1, card_bill_account_id: paidCard(twin), card_bill_style: "debit" });
  }
}

/** The card rows a line's stored match paid for. */
function paidRowIds(line: BankLine, cards: CardAccount[], rowsByCard: Map<number, CardRow[]>): number[] {
  if (line.card_bill_style === "debit") return line.card_bill_txn_id === null ? [] : [line.card_bill_txn_id];
  if (line.card_bill_style !== "credit" || line.card_bill_account_id === null) return [];
  const billedThatDay = (cardId: number) => (rowsByCard.get(cardId) ?? []).filter((r) => r.billDate === line.card_bill_date);
  let rows = billedThatDay(line.card_bill_account_id);
  if (total(rows) !== line.amount) {
    // One bill for several cards: the stored card is only the largest part of it.
    const info = readCardLine(line.description);
    const together = info ? cardsSharingABill(info, cards).flatMap((c) => billedThatDay(c.id)) : [];
    if (total(together) === line.amount) rows = together;
  }
  return rows.map((r) => r.id);
}

/** A line the user marked names a card but no day: it paid that card's nearest bill. */
function handMarkedBillRowIds(line: BankLine, cards: CardAccount[], rowsByCard: Map<number, CardRow[]>): number[] {
  if (line.internal !== 1 || line.card_bill_style !== null) return [];
  const card = cards.find((c) => c.id === line.card_bill_account_id);
  if (!card) return [];
  const billed = (rowsByCard.get(card.id) ?? []).filter((r) => r.billed === 1);
  const day = billByNumber(line, card, billed).card_bill_date;
  return billed.filter((r) => r.billDate === day).map((r) => r.id);
}

/** How far a numbered bill may be from the card's billing day to point at it. */
const BILL_DAY_WINDOW_DAYS = 10;

/**
 * Spec 32 (F75): money out naming exactly one synced card's last 4 digits
 * pays that card, sums or not. Two cards with those digits decide nothing,
 * and a cash withdrawal is never a card bill (its digits are often an ATM's).
 */
function namedCard(line: BankLine, cardLike: boolean, cards: CardAccount[]): CardAccount | null {
  if (line.amount >= 0 || isCashWithdrawal(line.description, line.amount)) return null;
  // On a line with no card wording, 1990 to 2099 is most likely a year ("ארנונה 2025").
  const numbers = standaloneNumbers(line.description).filter((n) => cardLike || !isLikelyYear(n));
  if (numbers.length === 0) return null;
  const named = cards.filter((c) => c.last4 !== null && numbers.includes(c.last4));
  return named.length === 1 ? (named[0] ?? null) : null;
}

function isLikelyYear(digits: string): boolean {
  const n = Number(digits);
  return n >= 1990 && n <= 2099;
}

/** The line pays the card in its own style. Credit: the nearest billing day within 10 days. Consumes no rows. */
function billByNumber(line: BankLine, card: CardAccount, rows: CardRow[]): MatchState {
  let billDate: IsoDate | null = null;
  if (card.mode === "credit") {
    const days = [...new Set(rows.map((r) => r.billDate))]
      .filter((d) => daysApart(d, line.date) <= BILL_DAY_WINDOW_DAYS)
      .sort((a, b) => daysApart(a, line.date) - daysApart(b, line.date) || a.localeCompare(b));
    billDate = days[0] ?? null;
  }
  return {
    internal: 1,
    possible_card_bill: 0,
    card_bill_account_id: card.id,
    card_bill_style: card.mode,
    card_bill_txn_id: null,
    card_bill_date: billDate,
  };
}

interface Wallet {
  id: number;
  /** First day bank withdrawals move into it. */
  since: IsoDate;
}

/**
 * The cash wallet and the first day withdrawals move into it: the first of
 * the month it started, the earlier of the month it was made and the month
 * of its oldest row. Older withdrawals stay spending, because the cash they
 * took out was never written down here.
 */
function loadWallet(db: Db): Wallet | null {
  const row = db
    .prepare(
      `SELECT a.id, a.created_at, (SELECT MIN(t.date) FROM transactions t WHERE t.account_id = a.id) AS first
       FROM accounts a WHERE a.kind = 'cash'`,
    )
    .get() as { id: number; created_at: string; first: IsoDate | null } | undefined;
  if (!row) return null;
  const made = israelMonth(new Date(row.created_at));
  const firstRow = row.first?.slice(0, 7) ?? made;
  return { id: row.id, since: `${firstRow < made ? firstRow : made}-01` };
}

/** A numbered line can only pay the card with that number. A line naming a
 *  company can only pay that company's cards. Otherwise any card. */
function eligibleByWording(info: CardLine, cards: CardAccount[]): CardAccount[] {
  if (info.numbers.length > 0) return cards.filter((c) => c.last4 !== null && info.numbers.includes(c.last4));
  if (info.companies.length > 0) {
    return cards.filter((c) => {
      const company = companyOf(c.provider);
      return company !== null && info.companies.includes(company);
    });
  }
  return cards;
}

/**
 * The cards a bank line can pay, by its wording (eligibleByWording); a Direct
 * line ("דירקט") goes to the cards set to "charged per purchase" when there
 * are any, so the user can point those lines at the Direct card once.
 */
function eligibleCards(info: CardLine, cards: CardAccount[]): CardAccount[] {
  const fit = eligibleByWording(info, cards);
  if (!info.direct) return fit;
  const perPurchase = fit.filter((c) => c.mode === "debit");
  return perPurchase.length > 0 ? perPurchase : fit;
}

/** Days from a card row to a day, by its billing day or its purchase day, whichever is closer. */
function daysFrom(row: { billDate: IsoDate; date: IsoDate }, day: IsoDate): number {
  return Math.min(daysApart(row.billDate, day), daysApart(row.date, day));
}

function debitMatches(line: BankLine, free: CardRow[]): Match[] {
  return (
    free
      .filter((r) => r.amount === line.amount && daysFrom(r, line.date) <= DEBIT_WINDOW_DAYS)
      // The closer of the two days, so the strongest pairing is the nearest one.
      .map((r) => ({ rows: [r], billDate: daysApart(r.date, line.date) < daysApart(r.billDate, line.date) ? r.date : r.billDate }))
  );
}

function cycleMatches(line: BankLine, free: CardRow[]): Match[] {
  const out: Match[] = [];
  for (const [billDate, rows] of groupBy(free, (r) => r.billDate)) {
    const sum = total(rows);
    if (sum !== 0 && sum === line.amount && daysApart(billDate, line.date) <= MATCH_WINDOW_DAYS) {
      out.push({ rows, billDate });
    }
  }
  return out;
}

function strongestFirst(a: Candidate, b: Candidate): number {
  return (
    // The wider window for one purchase only takes what nothing nearer claims.
    Number(a.days > MATCH_WINDOW_DAYS) - Number(b.days > MATCH_WINDOW_DAYS) ||
    Number(b.numbered) - Number(a.numbered) ||
    a.days - b.days ||
    a.line.date.localeCompare(b.line.date) ||
    a.line.id - b.line.id ||
    a.card.id - b.card.id ||
    a.billDate.localeCompare(b.billDate) ||
    (a.rows[0]?.id ?? 0) - (b.rows[0]?.id ?? 0)
  );
}

function otherStyle(mode: CardMode): Style {
  return mode === "debit" ? "credit" : "debit";
}

function total(rows: { amount: Agorot }[]): Agorot {
  return rows.reduce((sum, r) => sum + r.amount, 0);
}

function groupBy<T, K>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = out.get(k);
    if (list) list.push(item);
    else out.set(k, [item]);
  }
  return out;
}

function loadCards(db: Db): CardAccount[] {
  const rows = db
    .prepare("SELECT id, provider, account_number, card_mode FROM accounts WHERE kind = 'card' ORDER BY id")
    .all() as { id: number; provider: ProviderId; account_number: string; card_mode: CardMode }[];
  return rows.map((r) => ({ id: r.id, provider: r.provider, last4: last4(r.account_number), mode: r.card_mode }));
}

function loadCardRows(db: Db): CardRow[] {
  return db
    .prepare(
      `SELECT t.id, t.account_id AS accountId, t.amount, COALESCE(t.processed_date, t.date) AS billDate, t.date AS date,
         (t.status = 'completed' AND t.processed_date IS NOT NULL) AS billed
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE a.kind = 'card' AND t.gone_at IS NULL AND t.trashed_at IS NULL ORDER BY t.id`,
    )
    .all() as unknown as CardRow[];
}

function loadBankLines(db: Db): BankLine[] {
  return db
    .prepare(
      `SELECT t.id, t.date, t.amount, t.description, t.excluded, t.internal_by_user, t.internal,
         t.possible_card_bill, t.card_bill_account_id, t.card_bill_style, t.card_bill_txn_id, t.card_bill_date
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE a.kind = 'bank' AND t.gone_at IS NULL AND t.trashed_at IS NULL ORDER BY t.date, t.id`,
    )
    .all() as unknown as BankLine[];
}

// ---- User decisions ----

/**
 * The user's word on whether rows are internal. `null` hands the rows back
 * to the matcher. Either way card bills are recomputed, because freeing or
 * taking a bank line can change what other lines match. `before` holds each
 * named row's state as it was, for Undo (`restoreInternal`).
 */
export function setInternalByUser(
  db: Db,
  ids: number[],
  internal: boolean | null,
  now = new Date(),
): { updated: number; before: CardBillState[] } {
  assertIds(ids);
  check(internal === null || typeof internal === "boolean");
  const at = now.toISOString();
  return transaction(db, () => {
    const clearMatch = `card_bill_account_id = NULL, card_bill_style = NULL, card_bill_txn_id = NULL,
      card_bill_date = NULL, possible_card_bill = 0, updated_at = ?`;
    const sql =
      internal === null
        ? `UPDATE transactions SET internal = 0, internal_by_user = 0, ${clearMatch} WHERE id = ?`
        : internal
          ? "UPDATE transactions SET internal = 1, internal_by_user = 1, possible_card_bill = 0, updated_at = ? WHERE id = ?"
          : `UPDATE transactions SET internal = 0, internal_by_user = 1, ${clearMatch} WHERE id = ?`;
    const stmt = db.prepare(sql);
    const before = cardBillStatesOf(db, ids);
    let updated = 0;
    for (const id of new Set(ids)) updated += Number(stmt.run(at, id).changes);
    applyCardBills(db);
    return { updated, before };
  });
}

/**
 * "This pays a card I track", naming the card (spec 61). The line uses up no
 * card rows. Undo is `restoreInternal(before)`.
 */
export function setCardBillByUser(
  db: Db,
  id: number,
  accountId: number,
  now = new Date(),
): { updated: number; before: CardBillState[] } {
  check(isId(id) && isId(accountId));
  return transaction(db, () => {
    check(db.prepare("SELECT 1 FROM accounts WHERE id = ? AND kind = 'card'").get(accountId) !== undefined);
    const before = cardBillStatesOf(db, [id]);
    const result = db
      .prepare(
        `UPDATE transactions SET internal = 1, internal_by_user = 1, possible_card_bill = 0, card_bill_account_id = ?,
           card_bill_style = NULL, card_bill_txn_id = NULL, card_bill_date = NULL, updated_at = ? WHERE id = ?`,
      )
      .run(accountId, now.toISOString(), id);
    applyCardBills(db);
    return { updated: Number(result.changes), before };
  });
}

/**
 * Undo of `setInternalByUser`: writes each row back as `before` reported it,
 * then rematches. A row the matcher owned goes back to the matcher. A row the
 * user had marked keeps the mark and the card rows it used up, so no other
 * line can take them.
 */
export function restoreInternal(db: Db, states: CardBillState[], now = new Date()): { updated: number } {
  check(Array.isArray(states) && states.every(isCardBillState));
  check(new Set(states.map((s) => s.id)).size === states.length);
  if (states.length === 0) return { updated: 0 };

  return transaction(db, () => {
    // The subquery leaves the link empty if that card row was deleted for good meanwhile.
    const stmt = db.prepare(
      `UPDATE transactions SET internal = ?, internal_by_user = ?, possible_card_bill = ?, card_bill_account_id = ?,
         card_bill_style = ?, card_bill_txn_id = (SELECT id FROM transactions WHERE id = ?), card_bill_date = ?,
         updated_at = ? WHERE id = ?`,
    );
    let updated = 0;
    for (const s of states) {
      const result = stmt.run(
        s.internal ? 1 : 0,
        s.internalByUser ? 1 : 0,
        s.possibleCardBill ? 1 : 0,
        s.cardBillAccountId,
        s.cardBillStyle,
        s.cardBillTxnId,
        s.cardBillDate,
        now.toISOString(),
        s.id,
      );
      updated += Number(result.changes);
    }
    applyCardBills(db);
    return { updated };
  });
}

function cardBillStatesOf(db: Db, ids: number[]): CardBillState[] {
  const rows = db
    .prepare(
      `SELECT id, internal, internal_by_user, possible_card_bill, card_bill_account_id, card_bill_style,
         card_bill_txn_id, card_bill_date
       FROM transactions WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id`,
    )
    .all(JSON.stringify(ids)) as unknown as (MatchState & { id: number; internal_by_user: Bit })[];
  return rows.map((r) => ({
    id: r.id,
    internal: r.internal === 1,
    internalByUser: r.internal_by_user === 1,
    possibleCardBill: r.possible_card_bill === 1,
    cardBillAccountId: r.card_bill_account_id,
    cardBillStyle: r.card_bill_style,
    cardBillTxnId: r.card_bill_txn_id,
    cardBillDate: r.card_bill_date,
  }));
}

function isCardBillState(value: unknown): value is CardBillState {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Partial<CardBillState>;
  return (
    isId(s.id) &&
    typeof s.internal === "boolean" &&
    typeof s.internalByUser === "boolean" &&
    typeof s.possibleCardBill === "boolean" &&
    (s.cardBillAccountId === null || isId(s.cardBillAccountId)) &&
    (s.cardBillStyle === null || s.cardBillStyle === "credit" || s.cardBillStyle === "debit") &&
    (s.cardBillTxnId === null || isId(s.cardBillTxnId)) &&
    (s.cardBillDate === null || isIsoDate(s.cardBillDate))
  );
}

/** Switches a card between credit and debit style and rematches its bills. */
export function setCardMode(db: Db, accountId: number, mode: CardMode): void {
  check(isId(accountId) && (mode === "credit" || mode === "debit"));
  transaction(db, () => {
    const res = db.prepare("UPDATE accounts SET card_mode = ? WHERE id = ? AND kind = 'card'").run(mode, accountId);
    check(Number(res.changes) === 1);
    applyCardBills(db);
  });
}

// ---- Rows already in a file (spec 61) ----

export interface CardBillUpgrade extends CardBillStats {
  /** Lines the user had marked without a card that now have one. */
  handedBack: number;
}

/**
 * Lets a newer matcher fix the rows already in a file, once. It only marks
 * lines as card bills and never unmarks one, so no total goes up. Null when
 * this file had its upgrade.
 */
export function upgradeCardBills(db: Db): CardBillUpgrade | null {
  if (getCardBillMatcherVersion(db) >= CARD_BILL_MATCHER_VERSION) return null;
  return transaction(db, () => {
    const handedBack = handBackCardless(db);
    const stats = applyCardBills(db, { keepMarks: true });
    setCardBillMatcherVersion(db, CARD_BILL_MATCHER_VERSION);
    return { ...stats, handedBack };
  });
}

/**
 * A line marked "This pays a card I track" without a card goes back to the
 * matcher only if the matcher pairs it with a card. Lines the user marked as
 * spending, excluded or that nothing pairs stay as they are.
 */
function handBackCardless(db: Db): number {
  const cards = loadCards(db);
  const lines = loadBankLines(db);
  const cardless = new Set(
    lines
      .filter((l) => l.internal_by_user === 1 && l.internal === 1 && l.card_bill_account_id === null && l.excluded === 0)
      .map((l) => l.id),
  );
  const unprotected = lines.map((l) => (cardless.has(l.id) ? { ...l, internal_by_user: 0 as Bit } : l));
  const trial = planCardBills(cards, loadCardRows(db), unprotected, loadWallet(db));
  const cardIds = new Set(cards.map((c) => c.id));
  const paired = [...cardless].filter((id) => cardIds.has(trial.get(id)?.card_bill_account_id ?? 0));
  db.prepare("UPDATE transactions SET internal_by_user = 0 WHERE id IN (SELECT value FROM json_each(?))").run(
    JSON.stringify(paired),
  );
  return paired.length;
}

// ---- Why a "card bill?" line did not pair (spec 61) ----

/** A same-amount charge further from its bank line than this is another purchase, not a late one. */
const FAR_DAYS = 31;

export interface CardBillHint {
  /** The synced cards the line can pay, nearest first. */
  candidates: number[];
  reason: CardBillReason;
}

interface FlaggedLine {
  description: string;
  amount: Agorot;
  date: IsoDate;
}

/** For bank lines marked "card bill?": which cards they can pay and why none did. It decides nothing. */
export function cardBillHintsOf(db: Db): (line: FlaggedLine) => CardBillHint {
  const cards = loadCards(db);
  const rowsByCard = groupBy(loadCardRows(db), (r) => r.accountId);
  const lines = loadBankLines(db);
  const paid = new Set(lines.flatMap((l) => paidRowIds(l, cards, rowsByCard)));
  const paidBills = new Set([...paid, ...lines.flatMap((l) => handMarkedBillRowIds(l, cards, rowsByCard))]);
  // Dropped pending charges too, for the order only: a bank charge often matches one exactly.
  const charges = db
    .prepare(
      `SELECT t.account_id AS accountId, t.amount, COALESCE(t.processed_date, t.date) AS billDate, t.date AS date
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE a.kind = 'card' AND t.trashed_at IS NULL`,
    )
    .all() as unknown as Charge[];
  return (line) => {
    const info = readCardLine(line.description);
    const eligible = info ? eligibleCards(info, cards) : [];
    const perPurchase = info?.direct === true || isTemporaryCardLine(line.description);
    return {
      candidates: nearestFirst(eligible, charges, line),
      reason: reasonFor(line, perPurchase, eligible, rowsByCard, paid, paidBills),
    };
  };
}

interface Charge {
  accountId: number;
  amount: Agorot;
  billDate: IsoDate;
  date: IsoDate;
}

/** A card with a charge of the same amount comes first, the nearest one; then by id. */
function nearestFirst(cards: CardAccount[], charges: Charge[], line: FlaggedLine): number[] {
  const nearest = (cardId: number): number =>
    Math.min(
      Number.MAX_SAFE_INTEGER,
      ...charges.filter((c) => c.accountId === cardId && c.amount === line.amount).map((c) => daysFrom(c, line.date)),
    );
  return cards.map((c) => c.id).sort((a, b) => nearest(a) - nearest(b) || a - b);
}

/** Something that could pay a line: one card row, or one card's billing day. */
interface Payable {
  accountId: number;
  amount: Agorot;
  days: number;
  /** A bank line already pays one of its rows. */
  taken: boolean;
}

interface BillingDay extends Payable {
  /** A bank line already pays the whole bill. */
  billPaid: boolean;
}

function reasonFor(
  line: FlaggedLine,
  perPurchase: boolean,
  cards: CardAccount[],
  rowsByCard: Map<number, CardRow[]>,
  paid: Set<number>,
  paidBills: Set<number>,
): CardBillReason {
  if (cards.length === 0) return { code: "no_card" };
  const rowsOf = (card: CardAccount) => rowsByCard.get(card.id) ?? [];
  const singles: Payable[] = cards.flatMap((card) =>
    rowsOf(card).map((r) => ({ accountId: card.id, amount: r.amount, days: daysFrom(r, line.date), taken: paid.has(r.id) })),
  );
  // A line for one purchase has no billing day to compare with.
  const billingDays: BillingDay[] = perPurchase
    ? []
    : cards
        .filter((card) => card.mode === "credit")
        .flatMap((card) =>
          [...groupBy(rowsOf(card).filter((r) => r.billed === 1), (r) => r.billDate)].map(([day, rows]) => ({
            accountId: card.id,
            amount: total(rows),
            days: daysApart(day, line.date),
            taken: rows.some((r) => paid.has(r.id)),
            billPaid: rows.every((r) => paidBills.has(r.id)),
          })),
        );

  const same = [...singles, ...billingDays]
    .filter((p) => p.amount === line.amount)
    .sort((a, b) => a.days - b.days || a.accountId - b.accountId);
  const taken = same.find((p) => p.taken && p.days <= DEBIT_WINDOW_DAYS);
  if (taken) return { code: "same_amount_taken", accountId: taken.accountId };
  const far = same.find((p) => !p.taken && p.days <= FAR_DAYS);
  if (far) return { code: "same_amount_far", accountId: far.accountId, days: far.days };

  const gap = (p: Payable): Agorot => Math.abs(line.amount - p.amount);
  const off = billingDays
    .filter((p) => !p.billPaid && p.days <= BILL_DAY_WINDOW_DAYS && p.amount !== 0 && p.amount !== line.amount && line.amount < 0)
    .sort((a, b) => a.days - b.days || gap(a) - gap(b) || a.accountId - b.accountId)[0];
  if (off) return { code: "bill_day_differs", accountId: off.accountId, gap: gap(off) };
  return { code: "no_purchase" };
}

export interface CardBillCounts {
  /** Bank lines CoinLeak paired with a card. */
  matched: number;
  /** "Card bill?" lines, by why they did not pair. */
  flagged: Record<CardBillReason["code"], number>;
  /** Lines the user marked as card bills. */
  byHand: number;
  cards: number;
}

/** Counts only, for the troubleshooting report. */
export function cardBillCounts(db: Db): CardBillCounts {
  const one = (sql: string): number => (db.prepare(sql).get() as { n: number }).n;
  const flagged = { same_amount_far: 0, same_amount_taken: 0, bill_day_differs: 0, no_purchase: 0, no_card: 0 };
  const lines = db
    .prepare(`WITH ledger AS (${LEDGER_SQL}) SELECT description, amount, date FROM ledger WHERE flag_possible_card_bill`)
    .all() as unknown as FlaggedLine[];
  const hintFor = cardBillHintsOf(db);
  for (const line of lines) flagged[hintFor(line).reason.code]++;
  return {
    matched: one(
      `SELECT COUNT(*) AS n FROM transactions t JOIN accounts a ON a.id = t.card_bill_account_id
       WHERE t.trashed_at IS NULL AND t.gone_at IS NULL AND t.internal = 1 AND t.internal_by_user = 0 AND a.kind = 'card'`,
    ),
    flagged,
    byHand: one(
      `SELECT COUNT(*) AS n FROM transactions
       WHERE trashed_at IS NULL AND gone_at IS NULL AND internal = 1 AND internal_by_user = 1`,
    ),
    cards: one("SELECT COUNT(*) AS n FROM accounts WHERE kind = 'card'"),
  };
}
