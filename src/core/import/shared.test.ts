import { describe, expect, it } from "vitest";
import type { SharedImportInput } from "@shared/types";
import type { Db } from "../db";
import {
  deleteCategory,
  deleteGoneRows,
  emptyTrash,
  exportTransactionsCsv,
  ingest,
  listAccounts,
  listCategories,
  listTransactions,
  periodSummary,
  setCardMode,
  trashTransactions,
  updateTransactions,
} from "../ledger";
import { applyRules, createRule, deleteRule } from "../rules";
import { bank, categoryId, idOf, idsOf, newDb, NOW, snapshot, txn } from "../testing/ledger";
import { SPLITWISE_CSV, SPLITWISE_TRIP_CSV } from "../testing/splitwise";
import { settleUps } from "./shared-links";
import { importShared, listSharedGroups, previewSharedImport, readSharedFile, removeSharedGroup, setSharedRate } from "./shared";

const YEAR = { from: "2026-01-01", to: "2026-12-31" };

/** A bank whose history starts on `from`, with the ₪600 electricity bill I paid. */
function dbWithBank(from = "2026-01-01"): Db {
  const db = newDb();
  ingest(
    db,
    [
      bank([
        txn({ date: from, amount: -100, description: "FEE" }),
        txn({ date: "2026-01-04", amount: -60_000, description: "ELECTRIC CO" }),
      ]),
    ],
    { now: NOW },
  );
  return db;
}

function input(db: Db, patch: Partial<SharedImportInput> = {}): SharedImportInput {
  return {
    text: SPLITWISE_CSV,
    me: "Dana Test",
    group: "Flat",
    startDate: null,
    categories: [
      { name: "Electricity", categoryId: categoryId(db, "Home & Bills") },
      { name: "Groceries", categoryId: categoryId(db, "Groceries") },
    ],
    rates: [],
    ...patch,
  };
}

/** The sample with one line changed, or taken out; the totals follow so the file still adds up. */
function edited(change: (lines: string[]) => string[]): string {
  const lines = change(SPLITWISE_CSV.split("\n").filter((l) => /^2026-\d\d-\d\d,(?!Total)/.test(l)));
  const cents = (t: string) => Math.round(Number(t) * 100);
  const sums = [2, 1, 0].map((fromEnd) => lines.reduce((t, l) => t + cents(l.split(",").at(-1 - fromEnd) as string), 0));
  return [SPLITWISE_CSV.split("\n")[0], "", ...lines, "", `2026-01-31,Total balance, , ,ILS,${sums.map((c) => (c / 100).toFixed(2)).join(",")}`, ""].join("\n");
}

const row = (db: Db, description: string) => {
  const found = listTransactions(db).find((r) => r.description === description);
  if (!found) throw new Error("no such row");
  return found;
};

/** The sample as exported later, with one more expense. */
const nextMonth = (day: string): string =>
  SPLITWISE_CSV.replace(
    "2026-01-31,Total balance, , ,ILS,390.00,365.01,-755.01",
    `2026-02-10,Gas,Gas,90.00,ILS,-30.00,60.00,-30.00\n\n${day},Total balance, , ,ILS,360.00,425.01,-785.01`,
  );

describe("importing a group (spec 65)", () => {
  it("takes what the others owe off what I paid, and adds my share of the rest", () => {
    const db = dbWithBank();
    updateTransactions(db, [idOf(db, "ELECTRIC CO")], { categoryId: categoryId(db, "Home & Bills") });
    const before = periodSummary(db, YEAR);
    importShared(db, input(db), NOW);
    const after = periodSummary(db, YEAR);

    // The bank's row stays whole; the expense beside it takes off what the others owe.
    expect(row(db, "ELECTRIC CO")).toMatchObject({ amount: -60_000, counted: -60_000 });
    expect(row(db, "חשמל")).toMatchObject({ amount: 40_000, flow: "refund", categoryId: categoryId(db, "Home & Bills") });
    expect(row(db, "Water")).toMatchObject({ amount: -10_000, flow: "spending" });
    const home = (s: typeof after) => s.byParent.find((c) => c.categoryId === categoryId(db, "Home & Bills"))?.amount;
    expect(home(before)).toBe(60_000);
    expect(home(after)).toBe(20_000);
    expect(after.income).toBe(before.income);
    // Off: 400 on electricity, 20 on each coffee, 200 on the sofa and 80 for Rona. On: my share of what others paid, 100 + 30 + 200.
    expect(after.spending).toBe(before.spending - 72_000 + 33_000);
  });

  it("never touches a bank row", () => {
    const db = dbWithBank();
    const before = snapshot(db);
    importShared(db, input(db), NOW);
    expect(snapshot(db).slice(0, before.length)).toEqual(before);
  });

  it("previews exactly what the import then does, and saves nothing", () => {
    const db = dbWithBank("2026-01-06");
    // The electricity row of the bank is from the 4th, so the history starts there.
    const before = snapshot(db);
    const counts = previewSharedImport(db, input(db));
    expect(counts).toEqual({
      added: 7,
      changed: 0,
      removed: 0,
      same: 0,
      beforeStart: 1,
      notInvolving: 1,
      waiting: 0,
      // Two coffees, the sofa and what I paid for Rona.
      comesOff: 2_000 + 2_000 + 20_000 + 8_000,
      paidByMe: 4,
      // My share of the water, the vegetables and the transfer.
      adds: 10_000 + 3_000 + 20_000,
      paidByOthers: 3,
      // 390 owed to me on Splitwise: 320 less 330, and 400 for the electricity before the history.
      splitwise: { balance: 39_000, before: 40_000, paybacks: 0 },
      beforeHistory: 0,
      startDate: "2026-01-04",
      alreadyIn: null,
      older: false,
    });
    expect(snapshot(db)).toEqual(before);
    expect(listSharedGroups(db)).toEqual([]);
    const done = importShared(db, input(db), NOW);
    expect(done).toMatchObject(counts);
  });

  it("asks for a first day only when there is no bank history", () => {
    const db = newDb();
    expect(readSharedFile(db, SPLITWISE_CSV).bankStart).toBeNull();
    expect(() => previewSharedImport(db, input(db))).toThrow();
    expect(previewSharedImport(db, input(db, { startDate: "2026-01-10" }))).toMatchObject({ added: 3, beforeStart: 5 });
  });

  it("keeps the others' names in one place only", () => {
    const db = dbWithBank();
    importShared(db, input(db, { text: SPLITWISE_TRIP_CSV }), NOW);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    const naming = tables.filter((t) => /Omer/.test(JSON.stringify(db.prepare(`SELECT * FROM "${t.name}"`).all())));
    expect(naming.map((t) => t.name)).toEqual(["shared_expenses"]);
    expect(exportTransactionsCsv(db).text).not.toMatch(/Omer/);
  });

  it("next month's file has all of the past again: only what is new is added", () => {
    const db = dbWithBank();
    importShared(db, input(db), NOW);
    const before = listTransactions(db).length;
    const next = nextMonth("2026-02-28");
    // Under any file name it is known as the group it is.
    expect(readSharedFile(db, next).known).toEqual({ name: "Flat", me: "Dana Test" });
    expect(importShared(db, input(db, { text: next }), NOW)).toMatchObject({ added: 1, changed: 0, removed: 0 });
    expect(listTransactions(db)).toHaveLength(before + 1);
  });

  it("refuses the same expenses as a second group, and an older file over a newer one", () => {
    const db = dbWithBank();
    importShared(db, input(db, { text: nextMonth("2026-02-28") }), NOW);
    const total = periodSummary(db, YEAR).spending;
    expect(previewSharedImport(db, input(db, { group: "Flat 2", text: nextMonth("2026-03-31") }))).toMatchObject({ alreadyIn: "Flat", older: false });
    expect(() => importShared(db, input(db, { group: "Flat 2", text: nextMonth("2026-03-31") }), NOW)).toThrow();
    expect(previewSharedImport(db, input(db))).toMatchObject({ alreadyIn: null, older: true });
    expect(() => importShared(db, input(db), NOW)).toThrow();
    expect(periodSummary(db, YEAR).spending).toBe(total);
    // Another group with the same people is fine.
    expect(readSharedFile(db, SPLITWISE_TRIP_CSV).known).toBeNull();
    importShared(db, input(db, { group: "Trip", text: SPLITWISE_TRIP_CSV }), NOW);
  });

  it("knows the group when I have another name on Splitwise now", () => {
    const db = dbWithBank();
    importShared(db, input(db), NOW);
    const text = SPLITWISE_CSV.replace("Dana Test", "Dana Demo");
    expect(readSharedFile(db, text).known).toEqual({ name: "Flat", me: "Dana Demo" });
    expect(previewSharedImport(db, input(db, { text, me: "Dana Demo", group: "our-home" })).alreadyIn).toBe("Flat");
    const before = snapshot(db);
    expect(importShared(db, input(db, { text, me: "Dana Demo" }), NOW)).toMatchObject({ added: 0, removed: 0 });
    expect(snapshot(db)).toEqual(before);
    expect(listSharedGroups(db)[0]?.me).toBe("Dana Demo");
  });

  it("with no bank history the day I choose counts, also an earlier one later", () => {
    const db = newDb();
    importShared(db, input(db, { startDate: "2026-01-10" }), NOW);
    expect(previewSharedImport(db, input(db, { startDate: "2026-01-01" }))).toMatchObject({ added: 5, beforeStart: 0, startDate: "2026-01-01" });
    // Asked for nothing, it keeps the day from last time.
    expect(previewSharedImport(db, input(db))).toMatchObject({ added: 0, startDate: "2026-01-10" });
  });

  it("forgets a currency the group no longer has", () => {
    const db = dbWithBank();
    const head = "Date,Description,Category,Cost,Currency,Dana Test,Omer Sample";
    const shekels = "2026-02-01,Lunch,Dining out,20.00,ILS,10.00,-10.00";
    const total = "2026-02-28,Total balance, , ,ILS,10.00,-10.00";
    const euros = ["2026-02-02,Tram,Taxi,160.00,EUR,80.00,-80.00", "2026-02-28,Total balance, , ,EUR,80.00,-80.00"];
    importShared(db, input(db, { text: [head, shekels, ...euros, total].join("\n"), rates: [{ currency: "EUR", rate: 40_000 }] }), NOW);
    expect(listSharedGroups(db)[0]?.currencies.map((c) => [c.currency, c.balance])).toEqual([["ILS", 1_000], ["EUR", 8_000]]);
    importShared(db, input(db, { text: [head, shekels, total].join("\n") }), NOW);
    // The Tram row waits for the user as gone, and may count anyway, so its rate stays; nothing is owed.
    expect(listSharedGroups(db)[0]?.currencies.map((c) => [c.currency, c.balance])).toEqual([["ILS", 1_000], ["EUR", 0]]);
    deleteGoneRows(db, listTransactions(db, { flows: ["gone"] }).map((r) => r.id));
    importShared(db, input(db, { text: [head, shekels, total].join("\n") }), NOW);
    expect(listSharedGroups(db)[0]?.currencies.map((c) => c.currency)).toEqual(["ILS"]);
  });

  it("is not a bank account anywhere", () => {
    const db = dbWithBank();
    const { accountId } = importShared(db, input(db), NOW);
    expect(listAccounts(db).map((a) => a.id)).not.toContain(accountId);
    expect(exportTransactionsCsv(db).text).toContain("Flat (Splitwise)");
    expect(() => db.exec(`UPDATE accounts SET sync_enabled = 1 WHERE id = ${accountId}`)).toThrow();
    expect(() => setCardMode(db, accountId, "credit")).toThrow();
  });

  it("refuses a bad request", () => {
    const db = dbWithBank();
    expect(() => importShared(db, input(db, { me: "Nobody" }))).toThrow();
    expect(() => importShared(db, input(db, { group: "  " }))).toThrow();
    expect(() => importShared(db, input(db, { categories: [{ name: "Water", categoryId: 9999 }] }))).toThrow();
    expect(() => importShared(db, input(db, { rates: [{ currency: "CHF", rate: 0 }] }))).toThrow();
    expect(() => importShared(db, input(db, { text: "x".repeat(5_000_001) }))).toThrow();
    expect(listSharedGroups(db)).toEqual([]);
  });
});

describe("importing the group again", () => {
  it("changes nothing when the file is the same", () => {
    const db = dbWithBank();
    importShared(db, input(db), NOW);
    const before = snapshot(db);
    expect(importShared(db, input(db), new Date("2026-04-02T00:00:00Z"))).toMatchObject({ added: 0, changed: 0, removed: 0, same: 8 });
    expect(snapshot(db)).toEqual(before);
    expect(listSharedGroups(db)).toHaveLength(1);
  });

  it("changes an edited expense in place and keeps the user's edits", () => {
    const db = dbWithBank();
    importShared(db, input(db), NOW);
    const id = idOf(db, "Water");
    updateTransactions(db, [id], { note: "mine", categoryId: categoryId(db, "Food") });
    const text = edited((l) => l.map((x) => (x.includes("Water") ? "2026-01-05,Water,Water,330.00,ILS,-110.00,220.00,-110.00" : x)));
    expect(importShared(db, input(db, { text }), NOW)).toMatchObject({ added: 0, changed: 1, removed: 0 });
    expect(row(db, "Water")).toMatchObject({ id, amount: -11_000, note: "mine", categoryId: categoryId(db, "Food") });
  });

  it("marks an expense that left the group as gone, and takes it back", () => {
    const db = dbWithBank();
    importShared(db, input(db), NOW);
    const text = edited((l) => l.filter((x) => !x.includes("Water")));
    expect(importShared(db, input(db, { text }), NOW)).toMatchObject({ removed: 1, changed: 0 });
    expect(row(db, "Water").flow).toBe("gone");
    // Again: it is already gone.
    expect(importShared(db, input(db, { text }), NOW)).toMatchObject({ removed: 0 });
    expect(importShared(db, input(db), NOW)).toMatchObject({ added: 0, changed: 1 });
    expect(row(db, "Water").flow).toBe("spending");
  });

  it("does not guess between two expenses with one name and day", () => {
    const db = dbWithBank();
    importShared(db, input(db), NOW);
    expect(idsOf(db, "Coffee")).toHaveLength(2);
    const text = edited((l) => l.map((x) => (x.includes("Coffee") ? x.replace("30.00,ILS,20.00,-10.00,-10.00", "60.00,ILS,40.00,-20.00,-20.00") : x)));
    expect(importShared(db, input(db, { text }), NOW)).toMatchObject({ added: 2, removed: 2, changed: 0 });
  });

  it("does not bring back a row emptied from Trash, or untrash one", () => {
    const db = dbWithBank();
    importShared(db, input(db), NOW);
    trashTransactions(db, [idOf(db, "Water")]);
    emptyTrash(db);
    trashTransactions(db, [idOf(db, "Sofa")]);
    expect(importShared(db, input(db), NOW)).toMatchObject({ added: 0, removed: 0, changed: 0 });
    expect(idsOf(db, "Water")).toEqual([]);
    expect(listTransactions(db).some((r) => r.description === "Sofa")).toBe(false);
  });

  it("reaches further back when the bank history does", () => {
    const db = dbWithBank("2026-01-04");
    expect(importShared(db, input(db), NOW)).toMatchObject({ beforeStart: 1 });
    ingest(db, [bank([txn({ date: "2025-12-01", amount: -5, description: "OLD" })])], { now: NOW });
    expect(importShared(db, input(db), NOW)).toMatchObject({ added: 1, beforeStart: 0, startDate: "2025-12-01" });
  });
});

describe("categories of shared rows", () => {
  it("are the one chosen for the Splitwise category, whatever reruns the rules", () => {
    const db = dbWithBank();
    importShared(db, input(db, { categories: [{ name: "Water", categoryId: categoryId(db, "Food") }] }), NOW);
    const water = () => row(db, "Water");
    const shared = categoryId(db, "Food");
    expect(water()).toMatchObject({ flow: "spending", categoryId: shared, categorySource: null });

    const rule = createRule(db, {
      name: "Water",
      enabled: true,
      join: "all",
      conditions: [{ kind: "text", field: "description", mode: "contains", values: ["Water"] }],
      setCategoryId: categoryId(db, "Home & Bills"),
      setExcluded: null,
    });
    expect(water()).toMatchObject({ categoryId: categoryId(db, "Home & Bills"), categorySource: "rule" });
    deleteRule(db, rule.id);
    expect(water()).toMatchObject({ flow: "spending", categoryId: shared });
    applyRules(db, "all");
    ingest(db, [bank([txn({ date: "2026-02-01", amount: -1, description: "NEW" })])], { now: NOW });
    expect(water()).toMatchObject({ flow: "spending", categoryId: shared });
  });

  it("a new choice moves only rows no person and no rule sorted", () => {
    const db = dbWithBank();
    importShared(db, input(db), NOW);
    updateTransactions(db, [idOf(db, "Water")], { categoryId: categoryId(db, "Food") });
    const transport = categoryId(db, "Transportation");
    importShared(db, input(db, { categories: ["Water", "Groceries"].map((name) => ({ name, categoryId: transport })) }), NOW);
    expect(row(db, "Water").categoryId).toBe(categoryId(db, "Food"));
    expect(row(db, 'סופר, ירקות "טרי"').categoryId).toBe(transport);
  });

  it("remembers the choices, and suggests a category of the same name", () => {
    const db = dbWithBank();
    const suggested = (name: string) => readSharedFile(db, SPLITWISE_CSV).categories.find((c) => c.name === name)?.categoryId;
    expect(suggested("Groceries")).toBe(categoryId(db, "Groceries"));
    // A few of Splitwise's names have an obvious place here, when that category exists.
    expect(suggested("Electricity")).toBe(categoryId(db, "Bills & Utilities"));
    expect(suggested("Dining out")).toBe(categoryId(db, "Restaurants"));
    expect(suggested("Furniture")).toBeNull();
    importShared(db, input(db), NOW);
    expect(suggested("Electricity")).toBe(categoryId(db, "Home & Bills"));
  });

  it("remembers No category too, and does not suggest one again", () => {
    const db = dbWithBank();
    expect(readSharedFile(db, SPLITWISE_CSV).categories.find((c) => c.name === "Electricity")?.categoryId).not.toBeNull();
    importShared(db, input(db, { categories: [{ name: "Electricity", categoryId: null }] }), NOW);
    expect(readSharedFile(db, SPLITWISE_CSV).categories.find((c) => c.name === "Electricity")?.categoryId).toBeNull();
  });

  it("follows when a category is deleted", () => {
    const db = dbWithBank();
    importShared(db, input(db), NOW);
    const groceries = categoryId(db, "Groceries");
    const food = categoryId(db, "Food");
    expect(deleteCategory(db, groceries, food).ok).toBe(true);
    expect(readSharedFile(db, SPLITWISE_CSV).categories.find((c) => c.name === "Groceries")?.categoryId).toBe(food);
  });

  it("with no choice there is none, as for any new transaction", () => {
    const db = dbWithBank();
    const before = listCategories(db).length;
    importShared(db, input(db, { categories: [{ name: "Water", categoryId: null }] }), NOW);
    expect(row(db, "Water")).toMatchObject({ categoryId: null, flags: ["uncategorized"] });
    expect(listCategories(db)).toHaveLength(before);
  });
});

describe("other currencies and settle-ups", () => {
  const trip = (db: Db, rates: SharedImportInput["rates"] = []) => input(db, { text: SPLITWISE_TRIP_CSV, group: "Trip", rates });

  it("others' expenses count as nothing until there is a rate, then follow it", () => {
    const db = dbWithBank();
    const before = periodSummary(db, YEAR).spending;
    const { accountId, waiting } = importShared(db, trip(db), NOW);
    // The dinner and the hotel I paid.
    expect(waiting).toBe(2);
    expect(row(db, "Dinner")).toMatchObject({ amount: 0, originalAmount: -4_000, originalCurrency: "EUR" });
    expect(periodSummary(db, YEAR).spending).toBe(before);
    expect(listSharedGroups(db)[0]?.currencies).toEqual([
      { currency: "CHF", balance: 0, rate: null, autoRate: null, waiting: 1 },
      { currency: "EUR", balance: -4000, rate: null, autoRate: null, waiting: 1 },
    ]);

    setSharedRate(db, accountId, "EUR", 40_000);
    expect(row(db, "Dinner").amount).toBe(-16_000);
    expect(periodSummary(db, YEAR).spending).toBe(before + 16_000);
    // The next import keeps the rate.
    expect(importShared(db, trip(db), NOW)).toMatchObject({ waiting: 1, same: 3 });
    expect(row(db, "Dinner").amount).toBe(-16_000);
    setSharedRate(db, accountId, "EUR", null);
    expect(row(db, "Dinner").amount).toBe(0);
    expect(() => setSharedRate(db, accountId, "USD", 1)).toThrow();
  });

  it("take the rate from my own purchases at the time, unless I type one", () => {
    const db = dbWithBank();
    const buy = (date: string, amount: number, units: number) =>
      txn({ date, amount, description: "SHOP", originalAmount: units, originalCurrency: "EUR" });
    ingest(db, [bank([buy("2026-02-03", -3_900, -1_000), buy("2026-02-04", -12_300, -3_000), buy("2025-10-01", -9_000, -1_000)])], { now: NOW });
    expect(readSharedFile(db, SPLITWISE_TRIP_CSV).currencies).toEqual([
      { currency: "CHF", autoRate: null },
      { currency: "EUR", autoRate: 40_500 },
    ]);
    expect(previewSharedImport(db, trip(db)).waiting).toBe(1);
    const { accountId } = importShared(db, trip(db), NOW);
    expect(row(db, "Dinner").amount).toBe(-16_200);
    setSharedRate(db, accountId, "EUR", 42_000);
    expect(row(db, "Dinner").amount).toBe(-16_800);
  });

  it("a settle-up with no bank line is listed and counts as nothing", () => {
    const db = dbWithBank();
    importShared(db, trip(db, [{ currency: "CHF", rate: 42_000 }]), NOW);
    expect(row(db, "Settle-up")).toMatchObject({ amount: 42_000, flow: "internal", shared: { kind: "payment" } });
    expect(settleUps(db)).toMatchObject([{ group: "Trip", money: 10_000, currency: "CHF" }]);
  });
});

describe("removing a group", () => {
  it("puts every total back, Trash included, and the group can come again", () => {
    const db = dbWithBank();
    const before = { rows: snapshot(db), summary: periodSummary(db, YEAR) };
    const { accountId } = importShared(db, input(db), NOW);
    trashTransactions(db, [idOf(db, "Water")]);
    expect(removeSharedGroup(db, accountId)).toEqual({ deleted: 8 });
    expect(snapshot(db)).toEqual(before.rows);
    expect(periodSummary(db, YEAR)).toEqual(before.summary);
    expect(listSharedGroups(db)).toEqual([]);
    expect(importShared(db, input(db), NOW).added).toBe(8);
  });

  it("does not widen a rule limited to the group", () => {
    const db = dbWithBank();
    const { accountId } = importShared(db, input(db), NOW);
    createRule(db, {
      name: "Flat",
      enabled: true,
      join: "all",
      conditions: [{ kind: "account", accountId }],
      setCategoryId: categoryId(db, "Food"),
      setExcluded: null,
    });
    removeSharedGroup(db, accountId);
    expect(row(db, "ELECTRIC CO").categoryId).toBeNull();
    expect(listSharedGroups(db)).toEqual([]);
    expect(importShared(db, input(db), NOW)).toMatchObject({ accountId, added: 8 });
  });

  it("refuses an account that is not a group", () => {
    const db = dbWithBank();
    expect(() => removeSharedGroup(db, listAccounts(db)[0]?.id as number)).toThrow();
  });
});
