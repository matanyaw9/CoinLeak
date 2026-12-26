// What the user changes by hand on rows: category, note, day, exclusion, paid with,
// and counting a charge the bank dropped. Rules and syncs leave these alone.

import type { SQLInputValue } from "node:sqlite";
import type { ExcludedSource, ExclusionState, PaidWith, PaidWithSource, PaidWithState, TransactionPatch } from "@shared/types";
import { transaction, type Db } from "../db";
import { applyRulesInTransaction } from "../rules/engine";
import { applyCardBills } from "./card-bills";
import { isIsoDate, israelMonth } from "./dates";
import { isPaidWith } from "./paid-with";
import { assertIds, check, cleanNote, isId } from "./validate";

/**
 * The user's edits. Setting a category (even to none) or excluding or
 * including a row marks that field as the user's, so rules and syncs leave
 * it alone. Excluding or including a row rematches card bills, since
 * excluded bank lines are frozen, and returns each row's exclusion as it was.
 * Undo passes that back with `excludedSource`: `rule` or null hands the row
 * back to the rules, which run on it at once (spec 13). Setting `paidWith` (spec 55)
 * is the user's choice too; null clears it. Each row's value and source as they
 * were come back in `paidWithBefore`, for Undo. `goneCounted` (spec 59) is only
 * for rows the bank dropped: any other id rejects the whole call. `date` (spec 66)
 * is the day the row is shown and counted on, never in a month still to come,
 * which no list shows. The bank's date stays, so the next sync knows the row.
 */
export function updateTransactions(
  db: Db,
  ids: number[],
  patch: TransactionPatch,
  now = new Date(),
): { updated: number; before?: ExclusionState[]; paidWithBefore?: PaidWithState[] } {
  assertIds(ids);
  check(typeof patch === "object" && patch !== null);
  const sets: string[] = [];
  const params: SQLInputValue[] = [];

  if (patch.categoryId !== undefined) {
    check(patch.categoryId === null || isId(patch.categoryId));
    if (patch.categoryId !== null) {
      check(db.prepare("SELECT 1 FROM categories WHERE id = ?").get(patch.categoryId) !== undefined);
    }
    sets.push("category_id = ?", "category_source = 'user'");
    params.push(patch.categoryId);
  }
  if (patch.note !== undefined) {
    sets.push("note = ?");
    params.push(cleanNote(patch.note));
  }
  if (patch.date !== undefined) {
    check(patch.date === null || (isIsoDate(patch.date) && patch.date.slice(0, 7) <= israelMonth(now)));
    // The bank's own day is not a move.
    sets.push("moved_to = NULLIF(?, date)");
    params.push(patch.date);
  }
  const source = patch.excludedSource === undefined ? "user" : patch.excludedSource;
  check(patch.excludedSource === undefined || patch.excluded !== undefined);
  check(source === null || source === "user" || source === "rule");
  if (patch.excluded !== undefined) {
    check(typeof patch.excluded === "boolean");
    sets.push("excluded = ?", "excluded_source = ?");
    params.push(patch.excluded ? 1 : 0, source);
  }
  if (patch.paidWith !== undefined) {
    check(patch.paidWith === null || isPaidWith(patch.paidWith));
    // The user's choice, "Not set" included, so a sync does not guess again (owner, 2026-12-06).
    // Undo passes the old source back: "auto", or null for a row nobody had chosen.
    const paidSource = patch.paidWithSource === undefined ? "user" : patch.paidWithSource;
    check(paidSource === null || paidSource === "user" || paidSource === "auto");
    sets.push("paid_with = ?", "paid_with_source = ?");
    params.push(patch.paidWith, paidSource);
  } else {
    check(patch.paidWithSource === undefined);
  }
  if (patch.goneCounted !== undefined) {
    check(typeof patch.goneCounted === "boolean");
    sets.push("gone_counted = ?");
    params.push(patch.goneCounted ? 1 : 0);
  }
  if (sets.length === 0 || ids.length === 0) return { updated: 0 };

  return transaction(db, () => {
    const unique = [...new Set(ids)];
    if (patch.goneCounted !== undefined) checkDropped(db, unique);
    if (patch.date !== undefined) checkSynced(db, unique);
    const before = patch.excluded === undefined ? undefined : exclusionsOf(db, unique);
    const paidWithBefore = patch.paidWith === undefined ? undefined : paidWithOf(db, unique);
    const stmt = db.prepare(`UPDATE transactions SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`);
    let updated = 0;
    for (const id of unique) updated += Number(stmt.run(...params, now.toISOString(), id).changes);
    if (patch.excluded === false && source === "user") forgetPaysCard(db, unique);
    if (patch.excluded !== undefined && source !== "user") applyRulesInTransaction(db, { ids: unique }, now);
    if (patch.excluded !== undefined) applyCardBills(db);
    return { updated, ...(before && { before }), ...(paidWithBefore && { paidWithBefore }) };
  });
}

/** A cash row's date is changed in its own form (`editManualTransaction`). */
function checkSynced(db: Db, ids: number[]): void {
  const cash = db.prepare("SELECT 1 FROM transactions WHERE id IN (SELECT value FROM json_each(?)) AND source = 'manual'");
  check(cash.get(JSON.stringify(ids)) === undefined);
}

/** Every id is a row the bank no longer reports (`gone_at` is set). */
function checkDropped(db: Db, ids: number[]): void {
  const found = db
    .prepare("SELECT COUNT(*) AS n FROM transactions WHERE id IN (SELECT value FROM json_each(?)) AND gone_at IS NOT NULL")
    .get(JSON.stringify(ids)) as { n: number };
  check(found.n === ids.length);
}

/**
 * Spec 28: "Count again" asks for the row to count. A line the user had
 * marked "This pays a card I track" would still not count, so the mark is
 * dropped and the matcher decides again (flagged if no tracked card fits).
 * "Count it as spending" (internal 0 by the user) already counts and stays.
 */
function forgetPaysCard(db: Db, ids: number[]): void {
  db.prepare(
    `UPDATE transactions SET internal = 0, internal_by_user = 0
     WHERE id IN (SELECT value FROM json_each(?)) AND internal_by_user = 1 AND internal = 1`,
  ).run(JSON.stringify(ids));
}

function exclusionsOf(db: Db, ids: number[]): ExclusionState[] {
  const rows = db
    .prepare(
      `SELECT id, excluded, excluded_source FROM transactions WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id`,
    )
    .all(JSON.stringify(ids)) as unknown as { id: number; excluded: number; excluded_source: ExcludedSource | null }[];
  return rows.map((r) => ({ id: r.id, excluded: r.excluded === 1, excludedSource: r.excluded_source }));
}

function paidWithOf(db: Db, ids: number[]): PaidWithState[] {
  const rows = db
    .prepare(`SELECT id, paid_with, paid_with_source FROM transactions WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id`)
    .all(JSON.stringify(ids)) as unknown as { id: number; paid_with: PaidWith | null; paid_with_source: PaidWithSource | null }[];
  return rows.map((r) => ({ id: r.id, paidWith: r.paid_with, paidWithSource: r.paid_with_source }));
}
