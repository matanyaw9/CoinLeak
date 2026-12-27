// Categories of shared rows (spec 65). The user's choice and the rules come
// first; a row they leave empty gets the category chosen for its Splitwise
// category, or none, like any bank row. A row filled here has a category and no
// `category_source`, so a rule may still take it over.

import type { Db } from "../db";

/** Fills every empty shared row that has a choice. Runs after the rules, in the same transaction. */
export function fillSharedCategories(db: Db): void {
  db.exec(`UPDATE transactions SET category_id = (
      SELECT m.category_id FROM shared_expenses s JOIN shared_categories m ON m.name = s.category
      WHERE s.transaction_id = transactions.id AND s.kind = 'expense')
    WHERE category_id IS NULL AND category_source IS NULL AND id IN (SELECT transaction_id FROM shared_expenses)`);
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
