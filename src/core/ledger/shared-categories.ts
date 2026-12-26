// Categories of shared rows (spec 65). A shared row always has one, so money
// in on it is less spending and not income. The user's choice and the rules
// come first; a row they leave empty gets the category chosen for its
// Splitwise category, or "Shared expenses". Such a row has a category and no
// `category_source`, so a rule may still take it over.

import type { Db } from "../db";

const FALLBACK_NAME = "Shared expenses";
/** The name in `shared_categories` for Splitwise categories nobody chose for. */
const FALLBACK_KEY = "";

/** Fills every empty shared row. Runs after the rules, in the same transaction. */
export function fillSharedCategories(db: Db): void {
  const empty = db
    .prepare(
      `SELECT t.id, m.category_id FROM shared_expenses s
         JOIN transactions t ON t.id = s.transaction_id
         LEFT JOIN shared_categories m ON m.name = s.category
       WHERE t.category_id IS NULL AND t.category_source IS NULL AND s.kind = 'expense'`,
    )
    .all() as { id: number; category_id: number | null }[];
  if (empty.length === 0) return;
  const set = db.prepare("UPDATE transactions SET category_id = ? WHERE id = ?");
  let fallback: number | null = null;
  for (const row of empty) {
    const id = row.category_id ?? (fallback ??= fallbackCategory(db));
    set.run(id, row.id);
  }
}

/** Saves the choices and moves the rows no person and no rule sorted. */
export function setSharedCategories(db: Db, choices: { name: string; categoryId: number | null }[]): void {
  const save = db.prepare(
    `INSERT INTO shared_categories (name, category_id) VALUES (?, ?)
     ON CONFLICT (name) DO UPDATE SET category_id = excluded.category_id`,
  );
  for (const c of choices) save.run(c.name, c.categoryId);
  db.exec(`UPDATE transactions SET category_id = NULL
    WHERE category_source IS NULL AND id IN (SELECT transaction_id FROM shared_expenses)`);
  fillSharedCategories(db);
}

/** The category for the rest, made on first use and again if the user deleted it. */
function fallbackCategory(db: Db): number {
  const saved = db.prepare("SELECT category_id FROM shared_categories WHERE name = ?").get(FALLBACK_KEY) as
    | { category_id: number | null }
    | undefined;
  if (saved?.category_id != null) return saved.category_id;
  const same = db
    .prepare("SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND kind = 'expense' AND archived = 0 ORDER BY parent_id IS NOT NULL, id")
    .get(FALLBACK_NAME) as { id: number } | undefined;
  const id =
    same?.id ??
    Number(
      db
        .prepare(
          `INSERT INTO categories (name, kind, emoji, color, sort_order)
           SELECT ?, 'expense', '🤝', '#8FB8C9', COALESCE(MAX(sort_order), 0) + 1 FROM categories WHERE parent_id IS NULL`,
        )
        .run(FALLBACK_NAME).lastInsertRowid,
    );
  db.prepare(
    `INSERT INTO shared_categories (name, category_id) VALUES (?, ?)
     ON CONFLICT (name) DO UPDATE SET category_id = excluded.category_id`,
  ).run(FALLBACK_KEY, id);
  return id;
}
