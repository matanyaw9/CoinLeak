// Restore, choose what to keep (spec 41 B, 46 A): each choice leaves its parts
// and nothing of the others, without categories the profile gets the default
// ones and rows follow by name, rule-sorted rows keep what a rule gave them,
// and nothing removed is left in the file's bytes.

import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { seedDemo } from "@core/demo";
import { createCategory, listCategories, setBudget, updateCategory, updateTransactions } from "@core/ledger";
import { applyAllRules, createRule } from "@core/rules";
import { getSetting, setSetting } from "@core/settings";
import { categoryId, NOW } from "@core/testing/ledger";
import { ruleInput } from "@core/testing/rules";
import type { CategoryKind, RestoreKeep } from "@shared/types";
import { checkBackup, openDatabase, trimRestored, writeBackup, type Db } from "./index";
import { sameCategory, type Category } from "./restore";

const dirs: string[] = [];
const open: Db[] = [];
afterEach(() => {
  for (const db of open.splice(0)) if (db.isOpen) db.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const NOTE = "פתק סודי מאוד";

/** The Demo profile plus an exception, a note, a tombstone, an ignoring rule, a Groceries budget and picked curves. */
function fullDatabase(): { db: Db; path: string } {
  const dir = mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-restore-"));
  dirs.push(dir);
  const path = join(dir, "profile.db");
  const db = openDatabase(path);
  open.push(db);
  seedDemo(db, NOW);
  createRule(db, ruleInput({ matchText: "ארומה", setExcluded: true }), NOW);
  const [first, second] = column(db, "SELECT id FROM transactions ORDER BY id LIMIT 2") as number[];
  updateTransactions(db, [first as number], { note: NOTE });
  db.prepare("INSERT INTO rule_exceptions (rule_id, transaction_id) SELECT MIN(id), ? FROM rules").run(second as number);
  db.exec("INSERT INTO trash_tombstones SELECT account_id, 'gone-for-good', 0, '2026-01-01' FROM transactions LIMIT 1");
  setBudget(db, categoryId(db, "Groceries"), 150_000, { raiseParents: true });
  setSetting(db, { key: "addedProviders", value: ["discount", "visaCal"] });
  setSetting(db, { key: "homeCurveCategories", value: [categoryId(db, "Groceries")] });
  applyAllRules(db, NOW);
  return { db, path };
}

/** The first column of every row. */
const column = (db: Db, sql: string): unknown[] => db.prepare(sql).all().map((r) => Object.values(r)[0]);
const count = (db: Db, from: string): number => column(db, `SELECT COUNT(*) FROM ${from}`)[0] as number;

const categories = (db: Db) =>
  db
    .prepare(
      "SELECT id, parent_id, name, kind, emoji, color, archived, sort_order, essential, monthly_budget FROM categories ORDER BY id",
    )
    .all();

/** The categories a new, empty profile gets. */
function defaultCategories() {
  const db = openDatabase(":memory:");
  const rows = categories(db);
  db.close();
  return rows;
}

/** Each row's category by name, and who set it. */
const placed = (db: Db) =>
  db
    .prepare(
      `SELECT t.id, c.name, c.kind, t.category_source AS source, t.trashed_at IS NOT NULL AS trashed
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id ORDER BY t.id`,
    )
    .all() as { id: number; name: string | null; kind: string | null; source: string | null; trashed: number }[];

/** What a row shows of the rules' work, without who did it. */
const outcomes = (db: Db) =>
  db.prepare("SELECT id, category_id, excluded, internal, note, trashed_at FROM transactions ORDER BY id").all();

/** How much of each part a database holds. */
function parts(db: Db) {
  return {
    transactions: count(db, "transactions"),
    accounts: count(db, "accounts WHERE kind <> 'cash'"),
    ruleAccounts: count(db, "accounts WHERE id IN (SELECT account_id FROM rule_conditions)"),
    balances: count(db, "balance_snapshots"),
    syncRuns: count(db, "sync_runs"),
    tombstones: count(db, "trash_tombstones"),
    exceptions: count(db, "rule_exceptions"),
    rules: count(db, "rules"),
    conditions: count(db, "rule_conditions"),
    categoryBudgets: count(db, "categories WHERE monthly_budget IS NOT NULL"),
    total: getSetting(db, "budgetTotal"),
    curves: getSetting(db, "homeCurveCategories").length,
    addedBanks: getSetting(db, "addedProviders").length,
  };
}

/** Every choice main lets through: something kept, and no rules without categories. */
const CHOICES: RestoreKeep[] = [true, false]
  .flatMap((transactions) =>
    [true, false].flatMap((categories) => [true, false].map((rules) => ({ transactions, categories, rules }))),
  )
  .filter((k) => (k.transactions || k.categories) && (k.categories || !k.rules));

describe("trimRestored", () => {
  it("leaves nothing of Splitwise without the transactions, also when a kept rule is limited to a group", () => {
    const { db, path } = fullDatabase();
    const { id, name, me } = db
      .prepare("SELECT a.id, a.name, g.me FROM shared_groups g JOIN accounts a ON a.id = g.account_id")
      .get() as { id: number; name: string; me: string };
    const rule = ruleInput({ matchText: "Gardener", setCategoryId: categoryId(db, "Groceries") });
    createRule(db, { ...rule, conditions: [...rule.conditions, { kind: "account", accountId: id }] }, NOW);

    trimRestored(db, { transactions: false, categories: true, rules: true });

    // The rule still means only that group.
    expect(column(db, "SELECT name FROM accounts WHERE kind = 'shared'")).toEqual([name]);
    for (const table of ["shared_groups", "shared_currencies", "shared_categories", "shared_expenses", "shared_links"]) {
      expect(count(db, table), table).toBe(0);
    }
    db.close();
    expect(readFileSync(path).includes(Buffer.from(me))).toBe(false);
  });

  it.each(CHOICES)("transactions $transactions, categories $categories, rules $rules", (keep) => {
    const { db } = fullDatabase();
    const before = parts(db);
    for (const [part, n] of Object.entries(before)) expect(n, part).toBeTruthy();
    const own = categories(db);
    expect(own).not.toEqual(defaultCategories());
    const wallet = db.prepare("SELECT id, name FROM accounts WHERE kind = 'cash'").get();
    expect(wallet).toBeDefined();
    const shown = count(db, "transactions WHERE trashed_at IS NULL");
    const uncategorized = count(db, "transactions WHERE category_id IS NULL AND trashed_at IS NULL");

    const brought = trimRestored(db, keep);

    const t = keep.transactions;
    const c = keep.categories;
    const r = keep.rules;
    const lost = count(db, "transactions WHERE category_id IS NULL AND trashed_at IS NULL") - uncategorized;
    if (t && !c) expect(lost).toBeGreaterThan(0);
    expect(brought).toEqual({
      transactions: t ? shown : null,
      rules: r ? before.rules : null,
      categories: c,
      uncategorized: t && !c ? lost : null,
    });
    expect(parts(db)).toEqual({
      transactions: t ? before.transactions : 0,
      // The Demo has rules limited to one account: those accounts stay with the rules.
      accounts: t ? before.accounts : r ? before.ruleAccounts : 0,
      ruleAccounts: r ? before.ruleAccounts : 0,
      balances: t ? before.balances : 0,
      syncRuns: t ? before.syncRuns : 0,
      tombstones: t ? before.tombstones : 0,
      exceptions: t && r ? before.exceptions : 0,
      rules: r ? before.rules : 0,
      conditions: r ? before.conditions : 0,
      categoryBudgets: c ? before.categoryBudgets : 0,
      total: c ? before.total : null,
      curves: c ? before.curves : 0,
      // The banks the user added go with their accounts; a kept rule's account shows without it.
      addedBanks: t ? before.addedBanks : 0,
    });
    expect(categories(db)).toEqual(c ? own : defaultCategories());
    expect(db.prepare("SELECT id, name FROM accounts WHERE kind = 'cash'").get()).toEqual(wallet);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("without categories, each row goes to the default of its category's name and kind, or to none", () => {
    const { db } = fullDatabase();
    const add = (name: string, kind: CategoryKind, parent: string | null) => {
      const parentId = parent === null ? null : categoryId(db, parent);
      const made = createCategory(db, { name, kind, parentId, emoji: "🐾", color: "#112233" });
      if (!made.ok) throw new Error(made.problem);
      return made.category.id;
    };
    const ids = column(db, "SELECT id FROM transactions WHERE trashed_at IS NULL ORDER BY id LIMIT 7") as number[];
    const [inDefault, inMoved, inRecased, inOwn, inOtherKind, byHandNone, trashed] = ids as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const set = (row: number, category: number | null) => updateTransactions(db, [row], { categoryId: category });
    set(inDefault, categoryId(db, "Restaurants"));
    // A default the user moved and one they wrote in another case are still found by name.
    updateCategory(db, categoryId(db, "Small treats"), { parentId: categoryId(db, "Lifestyle") });
    set(inMoved, categoryId(db, "Small treats"));
    updateCategory(db, categoryId(db, "Fuel"), { name: "FUEL" });
    set(inRecased, categoryId(db, "FUEL"));
    set(inOwn, add("Dog walking", "expense", "Lifestyle"));
    set(inOtherKind, add("Fuel", "income", null));
    set(byHandNone, null);
    set(trashed, categoryId(db, "Dog walking"));
    db.prepare("UPDATE transactions SET trashed_at = '2026-03-01' WHERE id = ?").run(trashed);
    // New ids differ from old ones, so a match by id would show here.
    db.exec("PRAGMA foreign_keys = OFF");
    const restaurants = categoryId(db, "Restaurants");
    db.prepare("UPDATE categories SET id = 900 WHERE id = ?").run(restaurants);
    db.prepare("UPDATE transactions SET category_id = 900 WHERE category_id = ?").run(restaurants);
    db.prepare("UPDATE rules SET set_category_id = 900 WHERE set_category_id = ?").run(restaurants);
    db.exec("PRAGMA foreign_keys = ON");

    const names = new Set(
      (defaultCategories() as { name: string; kind: string }[]).map((c) => `${c.kind} ${c.name.toLowerCase()}`),
    );
    const before = placed(db);
    const stays = (row: (typeof before)[number]) =>
      row.name !== null && names.has(`${row.kind} ${row.name.toLowerCase()}`);
    const lost = before.filter((row) => row.name !== null && !stays(row) && row.trashed === 0).length;

    const brought = trimRestored(db, { transactions: true, categories: false, rules: false });

    expect(brought.uncategorized).toBe(lost);
    const after = new Map(placed(db).map((row) => [row.id, row]));
    expect(after.get(inDefault)).toMatchObject({ name: "Restaurants", source: "user" });
    expect(after.get(inMoved)).toMatchObject({ name: "Small treats", source: "user" });
    expect(after.get(inRecased)).toMatchObject({ name: "Fuel", source: "user" });
    for (const id of [inOwn, inOtherKind, trashed]) expect(after.get(id)).toMatchObject({ name: null, source: null });
    // Left without a category by hand: still the user's choice.
    expect(after.get(byHandNone)).toMatchObject({ name: null, source: "user" });
    // Every other row: its name in the defaults, or none.
    for (const row of before) {
      const now = after.get(row.id);
      expect(now?.name?.toLowerCase() ?? null).toBe(stays(row) ? row.name?.toLowerCase() : null);
    }
    expect(listCategories(db).some((c) => c.name === "Dog walking" || c.name === "Weekly shop")).toBe(false);
  });

  it("when two defaults share a name and kind, takes the one under a parent of the same name", () => {
    const tree = (...rows: [number, number | null, string][]) =>
      new Map<number, Category>(rows.map(([id, parent_id, name]) => [id, { id, parent_id, name, kind: "expense" }]));
    const defaults = tree([1, null, "Pets"], [2, null, "Car"], [3, 1, "Insurance"], [4, 2, "Insurance"]);
    const own = tree([7, null, "car"], [8, 7, "Insurance"], [9, null, "Boat"], [10, 9, "Insurance"]);

    expect(sameCategory(own.get(8) as Category, own, defaults)).toBe(4);
    expect(sameCategory(own.get(10) as Category, own, defaults)).toBeNull();
    expect(sameCategory({ id: 11, parent_id: null, name: "Insurance", kind: "expense" }, own, defaults)).toBeNull();
  });

  it("without rules, rows a rule sorted or ignored stay so, as the user's, and a rule run changes nothing", () => {
    const { db } = fullDatabase();
    const sorted = column(db, "SELECT id FROM transactions WHERE category_source = 'rule'") as number[];
    const ignored = column(db, "SELECT id FROM transactions WHERE excluded_source = 'rule' AND excluded = 1") as number[];
    expect(sorted.length).toBeGreaterThan(0);
    expect(ignored.length).toBeGreaterThan(0);
    const before = outcomes(db);

    trimRestored(db, { transactions: true, categories: true, rules: false });

    expect(outcomes(db)).toEqual(before);
    const source = (id: number, field: string) => column(db, `SELECT ${field} FROM transactions WHERE id = ${id}`)[0];
    for (const id of sorted) expect(source(id, "category_source")).toBe("user");
    for (const id of ignored) expect(source(id, "excluded_source")).toBe("user");
    expect(count(db, "transactions WHERE rule_id IS NOT NULL")).toBe(0);
    expect(applyAllRules(db, NOW)).toEqual({ changed: 0, sorted: 0 });
    expect(outcomes(db)).toEqual(before);
  });

  it("without transactions, an account a kept rule is limited to stays, emptied", () => {
    const { db } = fullDatabase();
    const named = "SELECT account_id FROM rule_conditions WHERE kind = 'account' ORDER BY rule_id";
    const conditions = column(db, named);
    expect(conditions.length).toBeGreaterThan(0);
    expect(count(db, "accounts WHERE kind <> 'cash'")).toBeGreaterThan(new Set(conditions).size);

    trimRestored(db, { transactions: false, categories: true, rules: true });

    expect(column(db, named)).toEqual(conditions);
    expect(column(db, "SELECT id FROM accounts WHERE kind <> 'cash' ORDER BY id")).toEqual(
      [...new Set(conditions as number[])].sort((a, b) => a - b),
    );
    expect(count(db, "accounts WHERE balance IS NOT NULL OR last_synced_at IS NOT NULL")).toBe(0);
  });

  it("leaves no removed text in the file or beside it, and the file still checks out", () => {
    const { db, path } = fullDatabase();
    // Without rules too: a kept rule rightly holds the shop names it looks for.
    const gone = column(
      db,
      "SELECT description FROM transactions UNION SELECT memo FROM transactions WHERE memo IS NOT NULL",
    ) as string[];
    gone.push(NOTE);
    expect(gone.length).toBeGreaterThan(20);
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    expect(readFileSync(path).includes(NOTE)).toBe(true);

    trimRestored(db, { transactions: false, categories: true, rules: false });

    expect(filesWith(path, gone)).toEqual([]);
    const backup = join(path, "..", "again.coinleak");
    writeBackup(db, backup);
    expect(checkBackup(backup)).toBeUndefined();
  });

  it("without categories, an own category's name is not in the file's bytes", () => {
    const { db, path } = fullDatabase();
    const name = "קטגוריה פרטית שלי";
    createCategory(db, { name, kind: "expense", parentId: null, emoji: "🐾", color: "#112233" });
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    expect(filesWith(path, [name])).toEqual([name]);

    trimRestored(db, { transactions: true, categories: false, rules: false });

    expect(filesWith(path, [name])).toEqual([]);
    const backup = join(path, "..", "again.coinleak");
    writeBackup(db, backup);
    expect(checkBackup(backup)).toBeUndefined();
  });
});

/** Which of these texts are in the database file or its -wal. */
function filesWith(path: string, texts: string[]): string[] {
  const bytes = Buffer.concat([path, `${path}-wal`].filter((p) => existsSync(p)).map((p) => readFileSync(p)));
  return texts.filter((text) => bytes.includes(text));
}
