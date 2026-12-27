// A draft rule from rows the user selected: `starts_with` on their longest
// common description prefix (the full text for one row), plus the account
// and amount span they share as further conditions, and their shared
// category. The window shows the account and amount off until opted in.
// Splitwise names are typed by hand ("Gardener May"), so there it is `contains`
// on the main word (spec 65).

import type { RuleCondition, RuleInput } from "@shared/types";
import type { Db } from "../db";
import { assertIds, check } from "../ledger/validate";
import { cleanText } from "./match";

interface PickedRow {
  account_id: number;
  by_hand: number;
  amount: number;
  description: string;
  category_id: number | null;
}

/** Unknown ids are skipped; at least one must exist. */
export function suggestRule(db: Db, ids: number[]): RuleInput {
  assertIds(ids);
  const rows = db
    .prepare(
      `SELECT account_id, amount, description, category_id, id IN (SELECT transaction_id FROM shared_expenses) AS by_hand
       FROM transactions WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id`,
    )
    .all(JSON.stringify(ids)) as unknown as PickedRow[];
  check(rows.length > 0);

  const names = rows.map((r) => cleanText(r.description));
  const word = rows.every((r) => r.by_hand === 1) ? mainWord(names) : null;
  const text = word ?? commonPrefix(names);
  const sizes = rows.map((r) => Math.abs(r.amount));
  const accountId = shared(rows.map((r) => r.account_id));
  // No direction condition, so the merchant's refunds get the same category.
  const conditions: RuleCondition[] = [{ kind: "text", field: "description", mode: word === null ? "starts_with" : "contains", values: [text] }];
  if (accountId !== null) conditions.push({ kind: "account", accountId });
  conditions.push({ kind: "amount", min: Math.min(...sizes), max: Math.max(...sizes) });
  return {
    name: text,
    enabled: true,
    join: "all",
    conditions,
    setCategoryId: shared(rows.map((r) => r.category_id)),
    setExcluded: null,
  };
}

/** Words that say nothing alone, and those that change from one bill to the next. */
const NOT_MAIN = new Set(
  "the for and with from our new jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december".split(" "),
);

/** The first word of the first name that every name has: "Gardener May + June" gives "Gardener". Null with none. */
export function mainWord(names: string[]): string | null {
  const wordsOf = (name: string) => name.match(/[\p{L}\p{M}'"\u05F3\u05F4]{3,}/gu) ?? [];
  const lists = names.map((n) => wordsOf(n).map((w) => w.toLowerCase()));
  const main = wordsOf(names[0] ?? "").find((w) => !NOT_MAIN.has(w.toLowerCase()) && lists.every((l) => l.includes(w.toLowerCase())));
  return main ?? null;
}

/**
 * Longest common prefix, ignoring case. When it stops inside a word (a letter
 * or digit on both sides) it is cut back to the last whole word ("שופרסל דיל ר"
 * becomes "שופרסל דיל"), unless it is a single partial word. Empty when the
 * texts share nothing.
 */
export function commonPrefix(texts: string[]): string {
  const chars = texts.map((t) => Array.from(t));
  const first = chars[0] ?? [];
  const same = (a: string | undefined, b: string | undefined): boolean =>
    a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase();
  let n = 0;
  while (n < first.length && chars.every((c) => same(c[n], first[n]))) n++;

  let prefix = first.slice(0, n).join("");
  const midWord = isWordChar(first[n - 1]) && chars.some((c) => isWordChar(c[n]));
  const lastSpace = prefix.lastIndexOf(" ");
  if (midWord && lastSpace > 0) prefix = prefix.slice(0, lastSpace);
  return prefix.trim();
}

function isWordChar(c: string | undefined): boolean {
  return c !== undefined && /[\p{L}\p{N}]/u.test(c);
}

function shared<T>(values: T[]): T | null {
  const first = values[0];
  return first !== undefined && first !== null && values.every((v) => v === first) ? first : null;
}
