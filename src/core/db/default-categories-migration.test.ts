// Migrations 0018 (spec 48) and 0019 (spec 50), F104: a profile just made gets the new default
// categories, the owner's tree last; any profile with data, a budget or its own names keeps theirs.

import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrate, openDatabase } from "./index";
import { MIGRATIONS } from "./migrations";

/** A profile as it stood before migration `version`. */
function databaseBefore(version: number): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  for (const m of MIGRATIONS.filter((x) => x.version < version)) {
    db.exec(m.sql);
    db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, '')").run(m.version);
  }
  return db;
}

/** Runs migration 0018 alone, the way an app of that version would have. */
function migrateTo18(db: DatabaseSync): void {
  const m = MIGRATIONS.find((x) => x.version === 18);
  if (!m) throw new Error("no migration 18");
  db.exec(m.sql);
  db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (18, '')").run();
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
  it("makes exactly the new tree, each category with an emoji and a color", () => {
    const db = databaseBefore(18);
    migrateTo18(db);
    expect(tree(db)).toEqual(NEW_TREE);
    // Key order is the page order: expenses, then transfers, then income.
    expect(Object.keys(tree(db))).toEqual(Object.keys(NEW_TREE));
    expect(db.prepare("SELECT name FROM categories WHERE emoji IS NULL OR color IS NULL").all()).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM categories WHERE parent_id IS NOT NULL").get()).toEqual({ n: 25 });
  });

  it("replaces the old defaults and the Home chart's picks", () => {
    const db = databaseBefore(18);
    db.prepare("INSERT INTO settings (key, value) VALUES ('homeCurveCategories', '[11, 12]')").run();
    migrateTo18(db);
    expect(tree(db)).toEqual(NEW_TREE);
    expect(db.prepare("SELECT 1 FROM settings WHERE key = 'homeCurveCategories'").all()).toEqual([]);
  });

  it("keeps every category when the profile has a transaction, even a trashed one", () => {
    for (const trashed of ["NULL", "'2026-03-02'"]) {
      const db = databaseBefore(18);
      const before = names(db);
      db.exec(`INSERT INTO accounts (provider, kind, account_number, created_at) VALUES ('discount', 'bank', '1', '')`);
      db.exec(
        `INSERT INTO transactions (account_id, date, amount, description, status, dedup_hash, dedup_seq, created_at, updated_at, trashed_at)
         VALUES (1, '2026-03-01', -100, 'row', 'completed', 'h', 0, 'c', 'u', ${trashed})`,
      );
      migrateTo18(db);
      expect(names(db)).toEqual(before);
    }
  });

  it("keeps every category when the profile has a rule, a category budget or a total budget", () => {
    const withRule = databaseBefore(18);
    const before = names(withRule);
    withRule.exec("INSERT INTO rules (name, position, set_category_id, created_at, updated_at) VALUES ('r', 1, 1, '', '')");
    migrateTo18(withRule);
    expect(names(withRule)).toEqual(before);

    const withBudget = databaseBefore(18);
    withBudget.exec("UPDATE categories SET monthly_budget = 10000 WHERE name = 'Groceries'");
    migrateTo18(withBudget);
    expect(names(withBudget)).toEqual(before);

    const withTotal = databaseBefore(18);
    withTotal.exec("INSERT INTO settings (key, value) VALUES ('budgetTotal', '500000')");
    migrateTo18(withTotal);
    expect(names(withTotal)).toEqual(before);
  });

  it("keeps every category, and the Home chart's picks, when one was renamed or added", () => {
    const renamed = databaseBefore(18);
    const before = names(renamed);
    renamed.exec("UPDATE categories SET name = 'Food shopping' WHERE name = 'Groceries'");
    renamed.exec("INSERT INTO settings (key, value) VALUES ('homeCurveCategories', '[11]')");
    migrateTo18(renamed);
    expect(names(renamed)).toEqual(before.map((n) => (n === "Groceries" ? "Food shopping" : n)));
    expect(renamed.prepare("SELECT value FROM settings WHERE key = 'homeCurveCategories'").get()).toEqual({ value: "[11]" });

    const added = databaseBefore(18);
    added.exec("INSERT INTO categories (name, kind) VALUES ('Board games', 'expense')");
    const total = count(added);
    migrateTo18(added);
    expect(count(added)).toBe(total);
  });

  it("accepts a default the user only recased, and one deleted", () => {
    const db = databaseBefore(18);
    db.exec("UPDATE categories SET name = 'GROCERIES' WHERE name = 'Groceries'");
    db.exec("DELETE FROM categories WHERE name = 'Bars'");
    migrateTo18(db);
    expect(tree(db)).toEqual(NEW_TREE);
  });
});

// The owner's tree (spec 50): path | emoji | color | sort order. `*` is a color the owner left open.
const OWNER_TREE = [
  "expense/Groceries & Shop|🧺|#8DBF7F|1",
  "expense/Groceries & Shop/Groceries|🛒|#81B482|1",
  "expense/Groceries & Shop/Local shop|🏪|#A6C98C|2",
  "expense/Groceries & Shop/Specialty food|🧀|#A9BE78|3",
  "expense/Eating out & Treats|🍔|#E7A875|2",
  "expense/Eating out & Treats/Restaurants|🍽️|#E89B80|2",
  "expense/Eating out & Treats/Cafes|☕|#A57B5B|3",
  "expense/Eating out & Treats/Bars|🍺|#D9A05B|4",
  "expense/Eating out & Treats/Small treats|🍦|#E8B4A0|5",
  "expense/Shopping|🛍️|#DCB87A|3",
  "expense/Shopping/Online shopping|📦|#C9A86A|1",
  "expense/Shopping/Clothes & Shoes|👟|#D49A8A|2",
  "expense/Shopping/Other shopping|🏷️|#DCB87A|3",
  "expense/Shopping/Tech|💻|*|4",
  "expense/Transportation|🚗|#7D90CA|4",
  "expense/Transportation/Public Transport|🚌|#65AFD2|1",
  "expense/Transportation/Public Transport/Bus|🚍|#5BA4CC|1",
  "expense/Transportation/Public Transport/Train|🚆|#74BEDA|2",
  "expense/Transportation/Fuel|⛽|#8E9BD8|3",
  "expense/Transportation/Parking|🅿️|#9AA8C4|4",
  "expense/Transportation/Taxi|🚕|*|5",
  "expense/Transportation/Tolls|🛣️|#6E86B8|8",
  "expense/Transportation/Car repairs|🔧|#8A86C8|9",
  "expense/Transportation/Car insurance|☂️|#7C9CC6|10",
  "expense/Transportation/Car license & test|📋|#95A0CF|11",
  "expense/Lifestyle|✨|#D692BF|5",
  "expense/Lifestyle/Entertainment|🎬|#E499A4|2",
  "expense/Lifestyle/Personal Care|💇|#D5A4D7|3",
  "expense/Lifestyle/Sports & Hobbies|⚽|#7BB36B|4",
  "expense/Lifestyle/Impulsive buying|⚡|#E58FA0|6",
  "expense/Home & Bills|🏠|#A4C386|6",
  "expense/Home & Bills/Bills & Utilities|🧾|#B8A98F|1",
  "expense/Home & Bills/Home Rent|🛋️|#D3A96F|2",
  "expense/Home & Bills/Insurance|🛡️|#E59A99|3",
  "expense/Home & Bills/Subscriptions|🔁|#AB9DDB|4",
  "expense/Health & Family|🩷|#65C1D1|7",
  "expense/Health & Family/Health|🩺|#75BCA3|1",
  "expense/Health & Family/Kids & Childcare|👶|#E5D080|3",
  "expense/Health & Family/Pet Care|🐾|#6EBFB5|4",
  "expense/Health & Family/Pharmacy|🧴|*|5",
  "expense/Work|🧰|#8FA6B8|8",
  "expense/Work/Work equipment|💻|#8EA3C9|1",
  "expense/Work/Work travel|🧳|#7FB2C2|2",
  "expense/Work/Work meals|🥪|#C9B27F|3",
  "expense/Work/Courses & training|📚|#A59BD3|4",
  "expense/Others|🔄|#A2ABBB|9",
  "expense/Others/Cash & ATM|🏧|#DBC27F|1",
  "expense/Others/Transfers|💸|#A2AAC2|2",
  "expense/Others/Gifts & Donations|🎁|#D67BAA|3",
  "expense/Others/Fees & Taxes|🏛️|#C29B6F|4",
  "expense/Others/Interest|*|*|5",
  "expense/Others/Education|🎓|#94A0DD|6",
  "expense/Vacation|🏖️|*|10",
  "expense/Vacation/Flight|✈️|#64B8D2|1",
  "expense/Vacation/Hotel|🏨|*|2",
  "expense/Vacation/Attractions|🎢|*|3",
  "income/Salary|💼|#85B59A|101",
  "income/Freelance & Side Income|🧑‍💻|#C0D582|102",
  "income/Investment Income|📈|#7B85C9|103",
  "income/Refunds & Reimbursements|💵|#7DC8B3|104",
  "income/Miluim|🪖|*|105",
  "transfer/Savings & Investments|🏦|#8FB8C9|51",
  "transfer/Savings & Investments/Savings|🐷|#86BFA8|1",
  "transfer/Savings & Investments/Investments|📊|#8E9BD0|2",
];

/** Every category as `path|emoji|color|sort`, with `*` where the owner left emoji or color open. */
function owned(db: DatabaseSync): string[] {
  const rows = db.prepare("SELECT id, parent_id, name, kind, emoji, color, sort_order FROM categories").all() as {
    id: number;
    parent_id: number | null;
    name: string;
    kind: string;
    emoji: string | null;
    color: string | null;
    sort_order: number;
  }[];
  const path = (id: number): string => {
    const r = rows.find((x) => x.id === id) as (typeof rows)[number];
    return r.parent_id === null ? `${r.kind}/${r.name}` : `${path(r.parent_id)}/${r.name}`;
  };
  const open = new Set(["Tech", "Taxi", "Pharmacy", "Interest", "Vacation", "Hotel", "Attractions", "Miluim"]);
  return rows.map((r) => {
    const star = open.has(r.name);
    const emoji = r.name === "Interest" ? "*" : r.emoji;
    const color = star ? "*" : r.color;
    return `${path(r.id)}|${emoji}|${color}|${r.sort_order}`;
  });
}

describe("migration 0019 (the owner's default categories, F104)", () => {
  it("a fresh database has exactly the owner's tree", () => {
    const db = openDatabase(":memory:");
    expect(owned(db).sort()).toEqual([...OWNER_TREE].sort());
    expect(db.prepare("SELECT 1 FROM categories WHERE emoji IS NULL OR color IS NULL").all()).toEqual([]);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("the colors the owner left open differ from their siblings, and Interest has its own emoji", () => {
    const db = openDatabase(":memory:");
    const rows = db.prepare("SELECT name, parent_id, emoji, color FROM categories").all() as {
      name: string;
      parent_id: number | null;
      emoji: string;
      color: string;
    }[];
    for (const name of ["Tech", "Taxi", "Pharmacy", "Interest", "Vacation", "Hotel", "Attractions", "Miluim"]) {
      const row = rows.find((r) => r.name === name) as (typeof rows)[number];
      const siblings = rows.filter((r) => r.parent_id === row.parent_id && r.name !== name);
      expect(siblings.map((s) => s.color)).not.toContain(row.color);
    }
    const interest = rows.find((r) => r.name === "Interest") as (typeof rows)[number];
    expect(interest.emoji).not.toBe("💸");
  });

  it("replaces 0018's tree and the Home chart's picks, and runs once", () => {
    const db = databaseBefore(19);
    db.prepare("INSERT INTO settings (key, value) VALUES ('homeCurveCategories', '[3, 4]')").run();
    migrate(db);
    expect(owned(db).sort()).toEqual([...OWNER_TREE].sort());
    expect(db.prepare("SELECT 1 FROM settings WHERE key = 'homeCurveCategories'").all()).toEqual([]);
    const once = db.prepare("SELECT * FROM categories ORDER BY id").all();
    migrate(db);
    expect(db.prepare("SELECT * FROM categories ORDER BY id").all()).toEqual(once);
  });

  it("replaces the older defaults too, going through 0018 and 0019 together", () => {
    const db = databaseBefore(18);
    migrate(db);
    expect(owned(db).sort()).toEqual([...OWNER_TREE].sort());
  });

  it("keeps every category when the profile has a transaction, even a trashed one", () => {
    for (const trashed of ["NULL", "'2026-03-02'"]) {
      const db = databaseBefore(19);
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
    const withRule = databaseBefore(19);
    const before = names(withRule);
    withRule.exec("INSERT INTO rules (name, position, set_category_id, created_at, updated_at) VALUES ('r', 1, 1, '', '')");
    migrate(withRule);
    expect(names(withRule)).toEqual(before);

    const withBudget = databaseBefore(19);
    withBudget.exec("UPDATE categories SET monthly_budget = 10000 WHERE name = 'Supermarket'");
    migrate(withBudget);
    expect(names(withBudget)).toEqual(before);

    const withTotal = databaseBefore(19);
    withTotal.exec("INSERT INTO settings (key, value) VALUES ('budgetTotal', '500000')");
    migrate(withTotal);
    expect(names(withTotal)).toEqual(before);
  });

  it("keeps every category, and the Home chart's picks, when one was renamed or added", () => {
    const renamed = databaseBefore(19);
    const before = names(renamed);
    renamed.exec("UPDATE categories SET name = 'Food shopping' WHERE name = 'Supermarket'");
    renamed.exec("INSERT INTO settings (key, value) VALUES ('homeCurveCategories', '[3]')");
    migrate(renamed);
    expect(names(renamed)).toEqual(before.map((n) => (n === "Supermarket" ? "Food shopping" : n)));
    expect(renamed.prepare("SELECT value FROM settings WHERE key = 'homeCurveCategories'").get()).toEqual({ value: "[3]" });

    const added = databaseBefore(19);
    added.exec("INSERT INTO categories (name, kind) VALUES ('Board games', 'expense')");
    const total = count(added);
    migrate(added);
    expect(count(added)).toBe(total);
  });

  it("accepts a default the user only recased, and one deleted", () => {
    const db = databaseBefore(19);
    db.exec("UPDATE categories SET name = 'SUPERMARKET' WHERE name = 'Supermarket'");
    db.exec("DELETE FROM categories WHERE name = 'Delivery'");
    migrate(db);
    expect(owned(db).sort()).toEqual([...OWNER_TREE].sort());
  });
});
