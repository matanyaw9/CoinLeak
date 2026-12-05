// Migration 0018 (spec 48, F104): a profile just made gets the new default
// categories; any profile with data, a budget or its own names keeps theirs.

import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrate, openDatabase } from "./index";
import { MIGRATIONS } from "./migrations";

/** A profile as it stood after 0017, before the new defaults. */
function databaseBefore18(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  for (const m of MIGRATIONS.filter((x) => x.version < 18)) {
    db.exec(m.sql);
    db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, '')").run(m.version);
  }
  return db;
}

/** Each top level category with what sits in it, in the order the Categories page shows. */
function tree(db: DatabaseSync): Record<string, string[]> {
  const rows = db
    .prepare(
      `SELECT c.kind, c.name, c.parent_id, p.name AS parent FROM categories c LEFT JOIN categories p ON p.id = c.parent_id
       ORDER BY c.kind = 'income', COALESCE(p.sort_order, c.sort_order), c.sort_order`,
    )
    .all() as { kind: string; name: string; parent_id: number | null; parent: string | null }[];
  const out: Record<string, string[]> = {};
  for (const r of rows) {
    if (r.parent === null) out[`${r.kind} ${r.name}`] ??= [];
    else (out[`expense ${r.parent}`] ??= []).push(r.name);
  }
  return out;
}

const NEW_TREE = {
  "expense Groceries": ["Supermarket", "Local groceries", "Specialty food"],
  "expense Eating out": ["Restaurants & cafes", "Delivery", "Small treats"],
  "expense Home": ["Rent", "Bills & utilities", "Arnona & building", "Home & furniture"],
  "expense Transportation": ["Public transport", "Car", "Taxis"],
  "expense Shopping": ["Clothes & shoes", "Online shopping", "Other shopping"],
  "expense Fun": ["Entertainment", "Vacation", "Sports & hobbies"],
  "expense Personal": ["Personal care", "Subscriptions", "Education"],
  "expense Health": [],
  "expense Family & gifts": ["Kids", "Pets", "Gifts & donations"],
  "expense Fees & taxes": [],
  "transfer Savings": [],
  "transfer Investments": [],
  "transfer Between my accounts": [],
  "transfer Cash withdrawals": [],
  "income Salary": [],
  "income Side income": [],
  "income Refunds": [],
  "income Gifts received": [],
  "income Other income": [],
};

const count = (db: DatabaseSync): number => (db.prepare("SELECT COUNT(*) AS n FROM categories").get() as { n: number }).n;
const names = (db: DatabaseSync): string[] =>
  (db.prepare("SELECT name FROM categories ORDER BY id").all() as { name: string }[]).map((r) => r.name);

describe("migration 0018 (new default categories, F104)", () => {
  it("a fresh database has exactly the new tree, each category with an emoji and a color", () => {
    const db = openDatabase(":memory:");
    expect(tree(db)).toEqual(NEW_TREE);
    // Key order is the page order: expenses, then transfers, then income.
    expect(Object.keys(tree(db))).toEqual(Object.keys(NEW_TREE));
    expect(db.prepare("SELECT name FROM categories WHERE emoji IS NULL OR color IS NULL").all()).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM categories WHERE parent_id IS NOT NULL").get()).toEqual({ n: 25 });
  });

  it("replaces the old defaults and the Home chart's picks, and runs once", () => {
    const db = databaseBefore18();
    db.prepare("INSERT INTO settings (key, value) VALUES ('homeCurveCategories', '[11, 12]')").run();
    migrate(db);
    expect(tree(db)).toEqual(NEW_TREE);
    expect(db.prepare("SELECT 1 FROM settings WHERE key = 'homeCurveCategories'").all()).toEqual([]);
    const once = db.prepare("SELECT * FROM categories ORDER BY id").all();
    migrate(db);
    expect(db.prepare("SELECT * FROM categories ORDER BY id").all()).toEqual(once);
  });

  it("keeps every category when the profile has a transaction, even a trashed one", () => {
    for (const trashed of ["NULL", "'2026-03-02'"]) {
      const db = databaseBefore18();
      const before = names(db);
      db.exec(`INSERT INTO accounts (provider, kind, account_number, created_at) VALUES ('discount', 'bank', '1', '')`);
      db.exec(
        `INSERT INTO transactions (account_id, date, amount, description, status, dedup_hash, dedup_seq, created_at, updated_at, trashed_at)
         VALUES (1, '2026-03-01', -100, 'row', 'completed', 'h', 0, 'c', 'u', ${trashed})`,
      );
      migrate(db);
      expect(names(db)).toEqual(before);
    }
  });

  it("keeps every category when the profile has a rule, a category budget or a total budget", () => {
    const withRule = databaseBefore18();
    const before = names(withRule);
    withRule.exec("INSERT INTO rules (name, position, set_category_id, created_at, updated_at) VALUES ('r', 1, 1, '', '')");
    migrate(withRule);
    expect(names(withRule)).toEqual(before);

    const withBudget = databaseBefore18();
    withBudget.exec("UPDATE categories SET monthly_budget = 10000 WHERE name = 'Groceries'");
    migrate(withBudget);
    expect(names(withBudget)).toEqual(before);

    const withTotal = databaseBefore18();
    withTotal.exec("INSERT INTO settings (key, value) VALUES ('budgetTotal', '500000')");
    migrate(withTotal);
    expect(names(withTotal)).toEqual(before);
  });

  it("keeps every category, and the Home chart's picks, when one was renamed or added", () => {
    const renamed = databaseBefore18();
    const before = names(renamed);
    renamed.exec("UPDATE categories SET name = 'Food shopping' WHERE name = 'Groceries'");
    renamed.exec("INSERT INTO settings (key, value) VALUES ('homeCurveCategories', '[11]')");
    migrate(renamed);
    expect(names(renamed)).toEqual(before.map((n) => (n === "Groceries" ? "Food shopping" : n)));
    expect(renamed.prepare("SELECT value FROM settings WHERE key = 'homeCurveCategories'").get()).toEqual({ value: "[11]" });

    const added = databaseBefore18();
    added.exec("INSERT INTO categories (name, kind) VALUES ('Board games', 'expense')");
    const total = count(added);
    migrate(added);
    expect(count(added)).toBe(total);
  });

  it("accepts a default the user only recased, and one deleted", () => {
    const db = databaseBefore18();
    db.exec("UPDATE categories SET name = 'GROCERIES' WHERE name = 'Groceries'");
    db.exec("DELETE FROM categories WHERE name = 'Bars'");
    migrate(db);
    expect(tree(db)).toEqual(NEW_TREE);
  });
});
