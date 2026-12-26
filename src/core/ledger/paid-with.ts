// "Paid with" (spec 55, F115): the fixed list of ways to pay, and the guess
// from a bank line that names Bit or PayBox. A label only: no total changes.

import { PAID_WITH, type PaidWith } from "@shared/types";
import type { Db } from "../db";

export { PAID_WITH };

export const isPaidWith = (value: unknown): value is PaidWith => PAID_WITH.includes(value as PaidWith);

// A Hebrew letter on either side means the name is inside another word ("מוביט"
// is a shop, "ביטוח" is insurance). One prefix letter may stick to it: "בביט".
const NOT_IN_WORD_BEFORE = "(?<![\\u0590-\\u05FF])";
const NOT_IN_WORD_AFTER = "(?![\\u0590-\\u05FF])";
const PREFIX = "[במל]?";

const BIT = [new RegExp(`${NOT_IN_WORD_BEFORE}${PREFIX}ביט${NOT_IN_WORD_AFTER}`), /\bBIT\b/i];
const PAYBOX = [new RegExp(`${NOT_IN_WORD_BEFORE}${PREFIX}פיי?\\s?בוקס${NOT_IN_WORD_AFTER}`), /\bPAYBOX\b/i];

/** What a bank line's text says it was paid with, or null when it names neither Bit nor PayBox. */
export function guessPaidWith(text: string): "bit" | "paybox" | null {
  if (PAYBOX.some((p) => p.test(text))) return "paybox";
  if (BIT.some((p) => p.test(text))) return "bit";
  return null;
}

/**
 * After a sync saved its rows: a synced row with no value, or one the last
 * guess set (`auto`), gets Bit or PayBox when its text names one. A value the
 * user chose is never touched. Runs inside the sync's transaction. Returns how many rows changed.
 */
export function applyPaidWith(db: Db): number {
  const rows = db
    .prepare(
      `SELECT id, description, memo, paid_with FROM transactions
       WHERE source = 'sync' AND id NOT IN (SELECT transaction_id FROM shared_expenses) AND (paid_with_source IS NULL OR paid_with_source = 'auto')`,
    )
    .all() as unknown as { id: number; description: string; memo: string | null; paid_with: PaidWith | null }[];
  const set = db.prepare("UPDATE transactions SET paid_with = ?, paid_with_source = 'auto' WHERE id = ?");
  let changed = 0;
  for (const row of rows) {
    const guess = guessPaidWith(`${row.description} ${row.memo ?? ""}`);
    if (guess === null || guess === row.paid_with) continue;
    set.run(guess, row.id);
    changed += 1;
  }
  return changed;
}
