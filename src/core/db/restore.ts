// Restore, choose what to keep (spec 41 B, spec 46 A): takes out of a just
// restored database what the user did not bring over. Never run on a profile
// in use. Budgets travel with categories.

import type { RestoreCounts, RestoreKeep } from "@shared/types";
import { openDatabase, transaction, type Db } from "./index";

/**
 * Removes what was not kept, all or nothing, then rebuilds the file so no
 * removed value stays in it. Answers with what is left of each kept part.
 * Rules point at categories, so main never asks for rules without them.
 */
export function trimRestored(db: Db, keep: RestoreKeep): RestoreCounts {
  let uncategorized = 0;
  transaction(db, () => {
    // Rules first: they point at accounts and categories.
    if (!keep.rules) dropRules(db);
    if (!keep.transactions) dropTransactions(db);
    if (!keep.categories) uncategorized = useDefaultCategories(db);
  });
  // VACUUM rewrites the database; the checkpoint moves that into the file and empties the -wal.
  db.exec("VACUUM; PRAGMA wal_checkpoint(TRUNCATE)");
  return {
    transactions: keep.transactions ? count(db, "SELECT COUNT(*) AS n FROM transactions WHERE trashed_at IS NULL") : null,
    rules: keep.rules ? count(db, "SELECT COUNT(*) AS n FROM rules") : null,
    categories: keep.categories,
    uncategorized: keep.transactions && !keep.categories ? uncategorized : null,
  };
}

/** What a rule had sorted or ignored stays so, as the user's: a later rule run would clear it otherwise. */
function dropRules(db: Db): void {
  db.exec(`
    UPDATE transactions SET category_source = 'user' WHERE category_source = 'rule';
    UPDATE transactions SET excluded_source = 'user' WHERE excluded_source = 'rule';
    UPDATE transactions SET rule_id = NULL;
    -- Conditions and exceptions go with their rule.
    DELETE FROM rules;
  `);
}

/**
 * Every row, balance, sync run and Trash tombstone, and the accounts. Two
 * kinds of account stay, emptied: the cash wallet, and one a kept rule is
 * limited to, so that rule keeps its meaning.
 */
function dropTransactions(db: Db): void {
  db.exec(`
    DELETE FROM rule_exceptions;
    DELETE FROM balance_snapshots;
    DELETE FROM trash_tombstones;
    DELETE FROM transactions;
    -- Splitwise (spec 65): the user's name there, balances and rates, also of a group whose account stays for a rule.
    DELETE FROM shared_groups;
    DELETE FROM shared_categories;
    DELETE FROM sync_runs;
    DELETE FROM settings WHERE key = 'addedProviders';
    DELETE FROM accounts
      WHERE kind <> 'cash' AND id NOT IN (SELECT account_id FROM rule_conditions WHERE account_id IS NOT NULL);
    UPDATE accounts SET balance = NULL, last_synced_at = NULL;
  `);
}

export interface Category {
  id: number;
  parent_id: number | null;
  name: string;
  kind: string;
}

/**
 * Swaps the categories for the ones a new profile gets, without budgets.
 * Each row moves to the default of its category's name, or to none. Answers
 * with how many rows outside Trash lost their category.
 */
function useDefaultCategories(db: Db): number {
  const own = categoriesById(db);
  // Read before the delete, which leaves every row without a category (ON DELETE SET NULL).
  const rows = db
    .prepare("SELECT id, category_id, trashed_at FROM transactions WHERE category_id IS NOT NULL")
    .all() as { id: number; category_id: number; trashed_at: string | null }[];

  db.exec(`
    DELETE FROM categories;
    -- The other places that hold category ids or their budgets.
    DELETE FROM settings WHERE key IN ('budgetTotal', 'homeCurveCategories');
    -- Suggested again by name; left empty they would read as the user's "No category" (spec 65).
    DELETE FROM shared_categories;
  `);
  const defaults = addDefaultCategories(db);

  const place = db.prepare("UPDATE transactions SET category_id = ? WHERE id = ?");
  const clear = db.prepare("UPDATE transactions SET category_source = NULL WHERE id = ?");
  let lost = 0;
  for (const row of rows) {
    const found = sameCategory(own.get(row.category_id) as Category, own, defaults);
    if (found !== null) {
      place.run(found, row.id);
    } else {
      clear.run(row.id);
      if (row.trashed_at === null) lost++;
    }
  }
  return lost;
}

/** Copies in the categories of a fresh database, ids included. */
function addDefaultCategories(db: Db): Map<number, Category> {
  const fresh = openDatabase(":memory:");
  try {
    // Top level first: a category's parent must be there before it.
    const rows = fresh
      .prepare(
        `WITH RECURSIVE tree (id, depth) AS (
           SELECT id, 0 FROM categories WHERE parent_id IS NULL
           UNION ALL SELECT c.id, tree.depth + 1 FROM categories c JOIN tree ON c.parent_id = tree.id
         )
         SELECT c.* FROM categories c JOIN tree ON tree.id = c.id ORDER BY tree.depth, c.id`,
      )
      .all();
    for (const row of rows) {
      const columns = Object.keys(row);
      db.prepare(`INSERT INTO categories (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).run(
        ...Object.values(row),
      );
    }
    return categoriesById(fresh);
  } finally {
    fresh.close();
  }
}

/**
 * The default with this category's name and kind. When two have them, the one
 * whose parent has the same name as this category's parent. Else null.
 */
export function sameCategory(old: Category, own: Map<number, Category>, defaults: Map<number, Category>): number | null {
  const matches = [...defaults.values()].filter((d) => d.kind === old.kind && sameName(d.name, old.name));
  if (matches.length <= 1) return matches[0]?.id ?? null;
  const parentName = (c: Category, all: Map<number, Category>) =>
    c.parent_id === null ? "" : (all.get(c.parent_id) as Category).name;
  return matches.find((d) => sameName(parentName(d, defaults), parentName(old, own)))?.id ?? null;
}

/** Any case, as the category editor compares names. */
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function categoriesById(db: Db): Map<number, Category> {
  const rows = db.prepare("SELECT id, parent_id, name, kind FROM categories").all() as unknown as Category[];
  return new Map(rows.map((c) => [c.id, c]));
}

function count(db: Db, sql: string): number {
  return (db.prepare(sql).get() as { n: number }).n;
}
