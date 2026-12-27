// What the user says about Splitwise rows (spec 65): whether CoinLeak tracked a
// payment of theirs, and which bank line is a settle-up. Every decision returns
// how things were, for Undo.

import type { IsoDate, SharedMatchState, SharedSettleUp } from "@shared/types";
import { transaction, type Db } from "../db";
import { PAYMENT_SQL, settleShared } from "../ledger/shared-match";
import { assertIds, check, isId } from "../ledger/validate";
import { applyRulesInTransaction } from "../rules/engine";

type Before = { before: SharedMatchState[] };

/** Works the Splitwise rows of a file out again when it opens: an older version may have left them otherwise. */
export function refreshShared(db: Db): void {
  transaction(db, () => {
    const changes = () => (db.prepare("SELECT total_changes() AS n").get() as { n: number }).n;
    const before = changes();
    settleShared(db);
    if (changes() > before) applyRulesInTransaction(db, "all");
  });
}

/** The settle-ups with no bank line yet, newest first. `money` above zero came in. */
export function settleUps(db: Db): SharedSettleUp[] {
  return db
    .prepare(
      `SELECT t.id, a.name AS "group", t.date, -s.net AS money, s.currency
       FROM shared_expenses s JOIN transactions t ON t.id = s.transaction_id JOIN accounts a ON a.id = t.account_id
       WHERE s.kind = 'payment' AND t.trashed_at IS NULL AND t.gone_at IS NULL AND t.id NOT IN (SELECT shared_id FROM shared_links)
       ORDER BY t.date DESC, t.id DESC`,
    )
    .all() as unknown as { id: number; group: string; date: IsoDate; money: number; currency: string }[];
}

/** "This bank line is that settle-up": neither counts, since the expenses behind them do. */
export function matchShared(db: Db, id: number, bankId: number): Before {
  check(isId(id) && isId(bankId));
  return transaction(db, () => {
    const settleUp = settleUps(db).find((s) => s.id === id);
    const line = db
      .prepare(
        `SELECT COALESCE(NULLIF(b.amount, 0), b.original_amount, 0) AS money FROM transactions b JOIN accounts a ON a.id = b.account_id
         WHERE b.id = ? AND ${PAYMENT_SQL} AND b.id NOT IN (SELECT bank_id FROM shared_links)`,
      )
      .get(bankId) as { money: number } | undefined;
    check(settleUp !== undefined && line !== undefined && settleUp.money * line.money > 0);
    return decide(db, [id], (s) => ({ ...s, bankId, matching: "auto" }));
  });
}

/**
 * Takes a link apart: the bank line counts in full again. A settle-up is then not
 * linked again by itself, and neither is the line; an expense counts like any other the user paid.
 */
export function unmatchShared(db: Db, id: number): Before {
  check(isId(id));
  return transaction(db, () => {
    const row = db
      .prepare("SELECT s.kind, l.bank_id AS bankId FROM shared_links l JOIN shared_expenses s ON s.transaction_id = l.shared_id WHERE l.shared_id = ?")
      .get(id) as { kind: "expense" | "payment"; bankId: number } | undefined;
    check(row !== undefined);
    if (row.kind === "payment") db.prepare("INSERT OR IGNORE INTO shared_freed (bank_id) VALUES (?)").run(row.bankId);
    return decide(db, [id], (s) => ({ ...s, bankId: null, matching: row.kind === "payment" ? "ask" : "auto", moneyBack: false }));
  });
}

/** "CoinLeak tracked this payment", yes or no, for expenses the user paid. */
export function setSharedTracked(db: Db, ids: number[], tracked: boolean): Before & { beforeHistory: number } {
  assertIds(ids);
  check(typeof tracked === "boolean");
  return transaction(db, () => {
    const mine = db.prepare(
      `SELECT 1 FROM shared_expenses WHERE transaction_id = ? AND kind = 'expense' AND net > 0
         AND transaction_id NOT IN (SELECT shared_id FROM shared_links)`,
    );
    check(ids.length > 0 && ids.every((id) => mine.get(id) !== undefined));
    const done = decide(db, ids, (s) => ({ ...s, matching: tracked ? "auto" : "own", moneyBack: false }));
    // A rule may look at the amount.
    applyRulesInTransaction(db, { ids });
    const old = db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE internal = 1 AND id IN (SELECT value FROM json_each(?))");
    return { ...done, beforeHistory: (old.get(JSON.stringify(ids)) as { n: number }).n };
  });
}

/** Undo: puts every named row back as it was. */
export function restoreSharedMatches(db: Db, states: SharedMatchState[]): null {
  check(Array.isArray(states) && states.every(isState));
  return transaction(db, () => {
    const known = db.prepare("SELECT 1 FROM transactions WHERE id = ?");
    const unfree = db.prepare("DELETE FROM shared_freed WHERE bank_id = ?");
    for (const s of states) {
      save(db, s.bankId !== null && known.get(s.bankId) === undefined ? { ...s, bankId: null } : s);
      if (s.bankId !== null) unfree.run(s.bankId);
    }
    settleShared(db);
    applyRulesInTransaction(db, { ids: states.map((s) => s.id) });
    return null;
  });
}

function decide(db: Db, ids: number[], next: (now: SharedMatchState) => SharedMatchState): Before {
  const before = statesOf(db, ids);
  for (const s of before) save(db, next(s));
  settleShared(db);
  return { before };
}

function save(db: Db, { id, bankId, matching, moneyBack }: SharedMatchState): void {
  db.prepare("DELETE FROM shared_links WHERE shared_id = ? OR bank_id = ?").run(id, bankId);
  db.prepare("UPDATE shared_expenses SET matching = ?, money_back = ? WHERE transaction_id = ?").run(matching, Number(moneyBack), id);
  // The user's own link, made or put back. `settleShared` fills in what it counts as.
  if (bankId !== null) db.prepare("INSERT INTO shared_links (bank_id, shared_id, counted, by_hand) VALUES (?, ?, 0, 1)").run(bankId, id);
}

function statesOf(db: Db, ids: number[]): SharedMatchState[] {
  const rows = db
    .prepare(
      `SELECT s.transaction_id AS id, l.bank_id AS bankId, s.matching, s.money_back AS moneyBack
       FROM shared_expenses s LEFT JOIN shared_links l ON l.shared_id = s.transaction_id
       WHERE s.transaction_id IN (SELECT value FROM json_each(?)) ORDER BY id`,
    )
    .all(JSON.stringify(ids)) as unknown as (Omit<SharedMatchState, "moneyBack"> & { moneyBack: number })[];
  return rows.map((r) => ({ ...r, moneyBack: r.moneyBack === 1 }));
}

function isState(value: unknown): value is SharedMatchState {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Partial<SharedMatchState>;
  return isId(s.id) && typeof s.moneyBack === "boolean" && (s.bankId === null || isId(s.bankId)) && (s.matching === "auto" || s.matching === "ask" || s.matching === "own");
}
