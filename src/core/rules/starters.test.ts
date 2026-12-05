// Spec 13: starter lists are offered, never added on their own, skip
// categories the user renamed or removed, and become ordinary list rules.

import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS, migrate, type Db } from "../db";
import { ingest } from "../ledger/ingest";
import { NOW, bank, card, categoryId, charge, idOf, snapshot, txn } from "../testing/ledger";
import { lastRunId, ruleFields, textValues } from "../testing/rules";
import { applyRules } from "./engine";
import { knownPlaces } from "./places";
import { createRule, deleteRule, listRules, updateRule } from "./queries";
import { STARTER_LISTS } from "./starter-places";
import { addStarters, starterPreview } from "./starters";
import { listTransactions } from "../ledger/queries";
import { CARD_SPENDS } from "../demo/shops";
import { normalizeText } from "./match";

/**
 * A new profile as it was before 0018 (spec 48): the old default tree, which existing profiles keep.
 * Later migrations that touch no categories (0020, spec 55) still run.
 */
function oldDefaults(): Db {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  for (const m of MIGRATIONS.filter((x) => x.version < 18 || x.version > 19)) {
    db.exec(m.sql);
    db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, '')").run(m.version);
  }
  return db;
}

function ledger(): Db {
  const db = oldDefaults();
  ingest(
    db,
    [
      bank([
        txn({ date: "2026-03-01", amount: -12000, description: "שופרסל דיל רמת גן" }),
        txn({ date: "2026-03-02", amount: -8000, description: "RAMI LEVY HASHIKMA" }),
        txn({ date: "2026-03-03", amount: -1800, description: "ארומה תל אביב" }),
        txn({ date: "2026-03-04", amount: -4990, description: "NETFLIX.COM" }),
        txn({ date: "2026-03-05", amount: -5000, description: "חנות שכונתית" }),
      ]),
    ],
    { now: NOW },
  );
  return db;
}

const keys = (db: Db) => starterPreview(db).lists.map((l) => l.key);

describe("starter lists", () => {
  it("are data for every seeded category the spec names, without repeats", () => {
    expect(STARTER_LISTS.map((l) => l.key)).toEqual([
      "supermarkets",
      "cafes",
      "restaurants",
      "fuel",
      "parking",
      "publicTransport",
      "pharmacies",
      "telecom",
      "streaming",
      "investments",
      "savings",
    ]);
    for (const l of STARTER_LISTS)
      expect(new Set(l.names.map((n) => n.toLowerCase())).size, l.key).toBe(l.names.length);
  });

  it("are never added without the call: a fresh ledger, a sync and the preview create no rule", () => {
    const db = ledger();
    expect(listRules(db)).toEqual([]);
    const rows = snapshot(db);
    const preview = starterPreview(db);
    expect(listRules(db)).toEqual([]);
    expect(snapshot(db)).toEqual(rows);
    ingest(db, [card("4321", [charge("2026-03-06", -2000, "קופיקס", "2026-04-10")])], { now: NOW });
    applyRules(db, { runId: lastRunId(db) });
    expect(listRules(db)).toEqual([]);

    expect(preview.lists.map((l) => l.key)).toEqual(STARTER_LISTS.map((l) => l.key));
    const sorts = Object.fromEntries(preview.lists.map((l) => [l.key, l.sorts]));
    expect(sorts).toMatchObject({ supermarkets: 2, cafes: 1, streaming: 1, restaurants: 0 });
    expect(preview.sorts).toBe(4);
    expect(preview.lists.find((l) => l.key === "supermarkets")?.categoryId).toBe(categoryId(db, "Groceries"));
  });

  it("skip categories the user renamed or removed", () => {
    const db = ledger();
    db.prepare("UPDATE categories SET name = 'Coffee shops' WHERE name = 'Coffee & Cafes'").run();
    db.prepare("UPDATE categories SET archived = 1 WHERE name = 'Subscriptions'").run();
    db.prepare("DELETE FROM categories WHERE name = 'Health'").run();
    expect(keys(db)).toEqual([
      "supermarkets",
      "restaurants",
      "fuel",
      "parking",
      "publicTransport",
      "telecom",
      "investments",
      "savings",
    ]);
    addStarters(db, { keys: ["cafes", "streaming", "pharmacies"] });
    expect(listRules(db)).toEqual([]);
  });

  it("are added only as chosen, as ordinary list rules that sort and can be edited or deleted", () => {
    const db = ledger();
    const added = addStarters(db, { keys: ["supermarkets", "cafes", "unknown"] });
    expect(added).toEqual({ rules: 2, changed: 3 });
    const rules = listRules(db);
    expect(rules.map((r) => [r.name, r.enabled, r.join, r.setCategoryId, r.setExcluded])).toEqual([
      ["Groceries", true, "all", categoryId(db, "Groceries"), null],
      ["Coffee & Cafes", true, "all", categoryId(db, "Coffee & Cafes"), null],
    ]);
    expect(ruleFields(db, idOf(db, "RAMI LEVY HASHIKMA"))).toMatchObject({
      category_id: categoryId(db, "Groceries"),
      category_source: "rule",
    });
    expect(ruleFields(db, idOf(db, "חנות שכונתית"))).toMatchObject({ category_id: null });
    expect(knownPlaces(db).map((p) => p.names.length)).toEqual(
      [STARTER_LISTS[0], STARTER_LISTS[1]].map((l) => l?.names.length),
    );

    // Ordinary rules: editing and deleting work like any other.
    const [groceries, cafes] = rules;
    if (!groceries || !cafes) throw new Error("expected two rules");
    updateRule(db, groceries.id, {
      ...groceries,
      conditions: [{ kind: "text", field: "description", mode: "contains", values: ["שופרסל"] }],
    });
    expect(ruleFields(db, idOf(db, "RAMI LEVY HASHIKMA"))).toMatchObject({ category_id: null, category_source: null });
    deleteRule(db, cafes.id);
    expect(ruleFields(db, idOf(db, "ארומה תל אביב"))).toMatchObject({ category_id: null });
    // What is no longer on any list is offered again.
    expect(keys(db)).toContain("cafes");
  });

  it("offer only names no list has yet, and add them to the category's list rule", () => {
    const db = ledger();
    const mine = createRule(db, {
      name: "My cafes",
      enabled: true,
      join: "all",
      conditions: [{ kind: "text", field: "description", mode: "contains", values: ["Aroma", "My corner cafe"] }],
      setCategoryId: categoryId(db, "Coffee & Cafes"),
      setExcluded: null,
    });
    const cafes = starterPreview(db).lists.find((l) => l.key === "cafes");
    expect(cafes?.names).not.toContain("Aroma");
    expect(cafes?.names).toContain("ארומה");
    expect(cafes?.sorts).toBe(1);

    addStarters(db, { keys: ["cafes"] });
    const rules = listRules(db);
    expect(rules).toHaveLength(1);
    expect(textValues(rules[0] ?? mine).slice(0, 3)).toEqual(["Aroma", "My corner cafe", "ארומה"]);
    expect(keys(db)).not.toContain("cafes");
  });

  it("sort fuel into Fuel and parking into Parking (spec 18)", () => {
    const db = ledger();
    const preview = starterPreview(db).lists;
    expect(preview.find((l) => l.key === "fuel")?.categoryId).toBe(categoryId(db, "Fuel"));
    expect(preview.find((l) => l.key === "parking")?.categoryId).toBe(categoryId(db, "Parking"));
    expect(addStarters(db, { keys: ["fuel", "parking"] }).rules).toBe(2);
    expect(listRules(db).map((r) => r.setCategoryId)).toEqual([categoryId(db, "Fuel"), categoryId(db, "Parking")]);
    // Parking apps belong to the parking list only.
    const transit = STARTER_LISTS.find((l) => l.key === "publicTransport")?.names ?? [];
    expect(transit).not.toContain("Pango");
    expect(transit).not.toContain("Cellopark");
  });

  it("reject malformed keys", () => {
    const db = ledger();
    expect(() => addStarters(db, { keys: "cafes" })).toThrow("BAD_REQUEST");
    expect(() => addStarters(db, { keys: [1] })).toThrow("BAD_REQUEST");
    expect(listRules(db)).toEqual([]);
  });
});

// Spec 33 (F76): money to or from investments and savings counts as neither.
describe("investment and savings starter lists", () => {
  const listOf = (key: string) => STARTER_LISTS.find((l) => l.key === key);

  it("point at the seeded Investments and Savings, and are offered on a fresh profile", () => {
    const db = oldDefaults();
    const offered = starterPreview(db).lists;
    expect(offered.find((l) => l.key === "investments")?.categoryId).toBe(categoryId(db, "Investments"));
    expect(offered.find((l) => l.key === "savings")?.categoryId).toBe(categoryId(db, "Savings"));
    expect(listOf("investments")?.places.map((p) => p.parent)).toEqual(["Savings & Investments", null]);
    expect(listOf("savings")?.places.map((p) => p.parent)).toEqual(["Savings & Investments", null]);
  });

  it("make a buy and a sale at a listed broker, and a deposit both ways, count as neither", () => {
    const db = oldDefaults();
    ingest(
      db,
      [
        bank([
          txn({ date: "2026-03-01", amount: -100_000, description: "מיטב טרייד בע\"מ" }),
          txn({ date: "2026-03-02", amount: 40_000, description: "מיטב טרייד בע\"מ" }),
          txn({ date: "2026-03-03", amount: 25_000, description: "מכירת ני\"ע 123" }),
          txn({ date: "2026-03-04", amount: -50_000, description: "INTERACTIVE BROKERS LLC" }),
          txn({ date: "2026-03-05", amount: -150_000, description: "הפקדה לפיקדון" }),
          txn({ date: "2026-03-06", amount: 150_000, description: "פירעון פק\"מ" }),
          txn({ date: "2026-03-07", amount: -30_000, description: "הפקדה לקרן השתלמות" }),
        ]),
      ],
      { now: NOW },
    );
    addStarters(db, { keys: ["investments", "savings"] });
    const rows = listTransactions(db);
    expect(rows.map((r) => r.flow)).toEqual(Array(7).fill("transfer"));
    expect(new Set(rows.map((r) => r.categoryId))).toEqual(new Set([categoryId(db, "Investments"), categoryId(db, "Savings")]));
  });

  it("match no demo shop and no other starter list's names", () => {
    const fresh = [listOf("investments"), listOf("savings")].flatMap((l) => l?.names ?? []).map(normalizeText);
    const shops = [
      ...CARD_SPENDS.flatMap((s) => s.shops),
      ...STARTER_LISTS.filter((l) => l.key !== "investments" && l.key !== "savings").flatMap((l) => l.names),
    ].map(normalizeText);
    for (const name of fresh) {
      expect(shops.filter((shop) => shop.includes(name) || name.includes(shop)), name).toEqual([]);
    }
  });
});

// Spec 49: a new profile has the new default tree; the lists find it, old profiles keep the old places.
describe("starter lists on the new default categories", () => {
  const NEW_PLACES: Record<string, string> = {
    supermarkets: "Groceries",
    cafes: "Cafes",
    restaurants: "Restaurants",
    fuel: "Fuel",
    parking: "Parking",
    publicTransport: "Public Transport",
    pharmacies: "Health",
    telecom: "Bills & Utilities",
    streaming: "Subscriptions",
    investments: "Investments",
    savings: "Savings",
  };
  /** A profile just made: every migration, so the owner's tree (0019). */
  function newDb(): Db {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    migrate(db);
    return db;
  }
  const placeOf = (db: Db, id: number) =>
    (db.prepare("SELECT name FROM categories WHERE id = ?").get(id) as { name: string }).name;

  it("offers every list on a fresh database, in the place the spec names", () => {
    const db = newDb();
    const offered = starterPreview(db).lists;
    expect(offered.map((l) => l.key)).toEqual(STARTER_LISTS.map((l) => l.key));
    for (const l of offered) expect(placeOf(db, l.categoryId), l.key).toBe(NEW_PLACES[l.key]);
  });

  it("adds each list's rules to the new place, two lists sharing one category share its one list rule", () => {
    const db = newDb();
    const all = STARTER_LISTS.map((l) => l.key);
    // Each of the 11 lists has its own place in the owner's tree.
    expect(addStarters(db, { keys: all }).rules).toBe(11);
    const rules = listRules(db);
    expect(rules.map((r) => placeOf(db, r.setCategoryId as number)).sort()).toEqual(
      [...new Set(Object.values(NEW_PLACES))].sort(),
    );
    const fuel = rules.find((r) => r.setCategoryId === categoryId(db, "Fuel"));
    expect(fuel && textValues(fuel)).toEqual(expect.arrayContaining(["Paz"]));
    const cafes = rules.find((r) => r.setCategoryId === categoryId(db, "Cafes"));
    expect(cafes && textValues(cafes)).toEqual(expect.arrayContaining(["Aroma"]));
    const restaurants = rules.find((r) => r.setCategoryId === categoryId(db, "Restaurants"));
    expect(restaurants && textValues(restaurants)).toEqual(expect.arrayContaining(["McDonald"]));
    // Nothing is left to offer.
    expect(keys(db)).toEqual([]);
  });

  it("sorts a charge into the new place", () => {
    const db = newDb();
    ingest(db, [bank([txn({ date: "2026-03-01", amount: -12000, description: "שופרסל דיל" })])], { now: NOW });
    addStarters(db, { keys: ["supermarkets"] });
    expect(ruleFields(db, idOf(db, "שופרסל דיל"))).toMatchObject({ category_id: categoryId(db, "Groceries") });
  });

  it("previews each list's own rows, both lists counted", () => {
    const db = newDb();
    ingest(
      db,
      [bank([txn({ date: "2026-03-01", amount: -1800, description: "ארומה" }), txn({ date: "2026-03-02", amount: -4000, description: "וולט" })])],
      { now: NOW },
    );
    const preview = starterPreview(db);
    expect(preview.lists.find((l) => l.key === "cafes")?.sorts).toBe(1);
    expect(preview.lists.find((l) => l.key === "restaurants")?.sorts).toBe(1);
    expect(preview.sorts).toBe(2);
  });

  it("uses the old places on an old tree database", () => {
    const db = oldDefaults();
    const offered = starterPreview(db).lists;
    expect(offered).toHaveLength(STARTER_LISTS.length);
    const old: Record<string, string> = {
      supermarkets: "Groceries",
      cafes: "Coffee & Cafes",
      restaurants: "Restaurants",
      fuel: "Fuel",
      parking: "Parking",
      publicTransport: "Transport",
      pharmacies: "Health",
      telecom: "Bills & Utilities",
      streaming: "Subscriptions",
      investments: "Investments",
      savings: "Savings",
    };
    for (const l of offered) expect(placeOf(db, l.categoryId), l.key).toBe(old[l.key]);
  });

  it("finds a place by any case, and skips one the user renamed or moved", () => {
    const db = newDb();
    db.prepare("UPDATE categories SET name = 'SUPERMARKET' WHERE name = 'Supermarket'").run();
    db.prepare("UPDATE categories SET name = 'Healthcare' WHERE name = 'Health'").run();
    db.prepare("UPDATE categories SET archived = 1 WHERE name = 'Savings'").run();
    const offered = keys(db);
    expect(offered).toContain("supermarkets");
    expect(offered).not.toContain("pharmacies");
    expect(offered).not.toContain("savings");
    expect(offered).toContain("investments");
  });
});
