import { describe, expect, it } from "vitest";
import type { ScrapedTransaction, SharedImportInput, TransactionRow } from "@shared/types";
import type { Db } from "../db";
import {
  addManualTransaction,
  createCategory,
  editManualTransaction,
  emptyTrash,
  exportTransactionsCsv,
  ingest,
  listTransactions,
  listTransactionsWithDays,
  periodSummary,
  restoreTransactions,
  trashTransactions,
  updateTransactions,
} from "../ledger";
import { flagsOf, flowOf } from "../ledger/flow";
import { countedOf, toShekels } from "../ledger/shared-match";
import { createRule } from "../rules";
import { bank, card, categoryId, idOf, newDb, NOW, snapshot, txn } from "../testing/ledger";
import { importShared, listSharedGroups, previewSharedImport, removeSharedGroup, setSharedRate } from "./shared";
import { matchShared, refreshShared, restoreSharedMatches, setSharedTracked, settleUps, unmatchShared } from "./shared-links";

const YEAR = { from: "2026-01-01", to: "2026-12-31" };

/** One line of a two person export: `net` is mine. */
const line = (date: string, what: string, cost: number, net: number, currency = "ILS", category = "General"): string =>
  [date, what, category, cost.toFixed(2), currency, net.toFixed(2), (-net).toFixed(2)].join(",");
/** A settle-up of `amount` that came to me, or that I sent when below zero. */
const settled = (date: string, amount: number, currency = "ILS"): string => line(date, "x", Math.abs(amount), -amount, currency, "Payment");

function file(lines: string[]): string {
  const totals = new Map<string, number>();
  for (const l of lines) {
    const [, , , , currency = "", net = "0"] = l.split(",");
    totals.set(currency, (totals.get(currency) ?? 0) + Number(net));
  }
  return [
    "Date,Description,Category,Cost,Currency,Dana Test,Omer Sample",
    ...lines,
    ...[...totals].map(([c, net]) => `2026-03-31,Total balance, , ,${c},${net.toFixed(2)},${(-net).toFixed(2)}`),
  ].join("\n");
}

const inputOf = (lines: string[], more: Partial<SharedImportInput> = {}): SharedImportInput => ({
  text: file(lines),
  me: "Dana Test",
  group: "Flat",
  startDate: null,
  categories: [],
  rates: [],
  ...more,
});
const load = (db: Db, lines: string[], more?: Partial<SharedImportInput>) => importShared(db, inputOf(lines, more), NOW);

function dbWith(...rows: ScrapedTransaction[]): Db {
  const db = newDb();
  add(db, txn({ date: "2026-01-01", amount: -100, description: "FEE" }), ...rows);
  return db;
}
const add = (db: Db, ...rows: ScrapedTransaction[]) => ingest(db, [bank(rows)], { now: NOW, judgePending: false });
const pay = (date: string, amount: number, description: string, more: Partial<ScrapedTransaction> = {}) => txn({ date, amount, description, ...more });

const find = (db: Db, description: string): TransactionRow | undefined => listTransactions(db).find((r) => r.description === description);
const spending = (db: Db) => periodSummary(db, YEAR).spending - 100;
const income = (db: Db) => periodSummary(db, YEAR).income;
/** An expense matched to its payment, as an earlier version of this feature let the user do. */
const oldMatch = (db: Db, expense: string, payment: string) =>
  restoreSharedMatches(db, [{ id: idOf(db, expense), bankId: idOf(db, payment), matching: "auto", moneyBack: false }]);

describe("what a Splitwise expense counts as (spec 65)", () => {
  it("the whole story counts as my share: a dinner I paid, one a friend paid, and the settle-up between them", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"), pay("2026-02-20", 30_000, "BIT"));
    const done = load(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-05", "Pizza", 200, -100), settled("2026-02-19", 300)]);
    expect(done).toMatchObject({ paybacks: 1, comesOff: 40_000, paidByMe: 1, beforeHistory: 0 });
    expect(spending(db)).toBe(30_000);
    expect(income(db)).toBe(0);
    expect(find(db, "RESTAURANT")).toMatchObject({ amount: -60_000, counted: -60_000 });
    expect(find(db, "Dinner")).toMatchObject({ amount: 40_000, flow: "refund", shared: { paid: 60_000, share: 20_000, tracked: true, beforeHistory: false } });
    expect(find(db, "Pizza")).toMatchObject({ amount: -10_000, flow: "spending", shared: { tracked: null } });
    expect(find(db, "BIT")).toMatchObject({ flow: "internal", counted: 0, amount: 30_000, match: { kind: "payment" } });
    expect(find(db, "Settle-up")).toBeUndefined();
  });

  it("is less spending from the start, and still needs a category", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    load(db, [line("2026-02-01", "Dinner", 600, 400)]);
    const facts = { amount: 40_000, trashed: false, gone: false, goneCounted: false, excluded: false, internal: false, settleUp: false, sharedExpense: true, categoryKind: null };
    const flags = { ...facts, categoryId: null, categorySource: null, possibleCardBill: false };
    expect(find(db, "Dinner")).toMatchObject({ flow: flowOf(facts), flags: flagsOf(flags), categoryId: null });
    expect([flowOf(facts), flagsOf(flags)]).toEqual(["refund", ["uncategorized"]]);
    expect(listTransactions(db, { needsReview: true }).map((r) => r.description)).toContain("Dinner");
    // Money in at the bank with no category is income, as before.
    expect(flowOf({ ...facts, sharedExpense: false })).toBe("income");

    const food = categoryId(db, "Food");
    updateTransactions(db, [idOf(db, "Dinner"), idOf(db, "RESTAURANT")], { categoryId: food });
    expect(find(db, "Dinner")).toMatchObject({ flow: "refund", flags: [] });
    expect(periodSummary(db, YEAR).byCategory.find((c) => c.categoryId === food)?.amount).toBe(20_000);
  });

  it("is found by the whole bill, by what comes off or is added, and by the share", () => {
    const db = dbWith();
    load(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-03", "Pizza", 210, -70)]);
    const search = (text: string) => listTransactions(db, { search: text }).map((t) => t.description);
    const sized = (shekels: number) =>
      listTransactions(db, { amountMin: shekels * 100, amountMax: shekels * 100 }).map((t) => t.description);
    for (const amount of ["600", "400", "200"]) expect(search(amount), amount).toEqual(["Dinner"]);
    for (const amount of ["210", "70"]) expect(search(amount), amount).toEqual(["Pizza"]);
    expect([sized(600), sized(400), sized(210), sized(70)]).toEqual([["Dinner"], ["Dinner"], ["Pizza"], ["Pizza"]]);
    setSharedTracked(db, [idOf(db, "Dinner")], false);
    for (const amount of ["600", "200"]) expect(search(amount), amount).toEqual(["Dinner"]);
  });

  it("counts only the share when the user says the payment was not tracked, for one row or several, with Undo", () => {
    const db = dbWith();
    load(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-02", "Taxi", 50, 25), line("2026-02-03", "Pizza", 200, -100)]);
    const ids = [idOf(db, "Dinner"), idOf(db, "Taxi")];
    expect(spending(db)).toBe(10_000 - 40_000 - 2_500);
    // The group says what it does to spending, both ways, and follows the switch.
    expect(listSharedGroups(db)[0]).toMatchObject({ adds: 10_000, comesOff: 42_500 });
    const { before } = setSharedTracked(db, ids, false);
    expect(listSharedGroups(db)[0]).toMatchObject({ adds: 32_500, comesOff: 0 });
    expect(find(db, "Dinner")).toMatchObject({ amount: -20_000, flow: "spending", shared: { tracked: false } });
    expect(spending(db)).toBe(10_000 + 20_000 + 2_500);
    // The next import keeps the answer.
    load(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-02", "Taxi", 50, 25), line("2026-02-03", "Pizza", 200, -100)]);
    expect(find(db, "Taxi")?.amount).toBe(-2_500);
    restoreSharedMatches(db, before);
    expect(spending(db)).toBe(10_000 - 40_000 - 2_500);
    setSharedTracked(db, ids, false);
    setSharedTracked(db, ids, true);
    expect(find(db, "Dinner")?.amount).toBe(40_000);

    for (const bad of [[], [idOf(db, "Pizza")], [ids[0] as number, idOf(db, "FEE")], [9_999]]) {
      expect(() => setSharedTracked(db, bad, false), JSON.stringify(bad)).toThrow();
    }
  });

  it("rent the flat does not split equally lowers my rent with nothing to answer", () => {
    const db = dbWith(pay("2026-01-02", -600_000, "RENT CHECK"));
    createCategory(db, { name: "Rent", kind: "expense", parentId: null, emoji: "🔑", color: "#112233" });
    const rent = categoryId(db, "Rent");
    updateTransactions(db, [idOf(db, "RENT CHECK")], { categoryId: rent });
    // Dana and Omer each put in 100 for Rona, whose room is bigger. No money moved.
    const text = [
      "Date,Description,Category,Cost,Currency,Dana Test,Omer Sample,Rona Example",
      ...["01", "02"].map((m) => `2026-${m}-05,Rent balance,Rent,200.00,ILS,100.00,100.00,-200.00`),
      "2026-03-31,Total balance, , ,ILS,200.00,200.00,-400.00",
    ].join("\n");
    load(db, [], { text, categories: [{ name: "Rent", categoryId: rent }] });
    expect(spending(db)).toBe(580_000);
    expect(periodSummary(db, YEAR).byCategory.find((c) => c.categoryId === rent)?.amount).toBe(580_000);
  });

  it("with several payers what I am owed is known, but not my share", () => {
    const db = dbWith(pay("2026-02-01", -50_000, "MY PART"));
    const text = [
      "Date,Description,Category,Cost,Currency,Dana Test,Omer Sample,Rona Example",
      "2026-02-01,Sofa,Furniture,900.00,ILS,200.00,100.00,-300.00",
      "2026-03-31,Total balance, , ,ILS,200.00,100.00,-300.00",
    ].join("\n");
    load(db, [], { text });
    expect(find(db, "Sofa")).toMatchObject({ amount: 20_000, flow: "refund", shared: { paid: null, share: null } });
    expect(spending(db)).toBe(30_000);
    setSharedTracked(db, [idOf(db, "Sofa")], false);
    // It stays in the list, so it can be switched back (a user report).
    expect(listTransactions(db, { hideInternal: true }).find((r) => r.description === "Sofa")).toMatchObject({ amount: 0, flow: "spending", shared: { tracked: false, beforeHistory: false } });
    expect(spending(db)).toBe(50_000);
  });

  it("what I paid before the card history counts as nothing, until the history reaches it or I say so", () => {
    const db = dbWith();
    ingest(db, [card("4321", [pay("2026-02-01", -500, "CARD"), pay("2025-06-01", -500, "PLAN", { installment: { number: 9, total: 12 } })])], { now: NOW, judgePending: false });
    const lines = [line("2026-01-10", "Old dinner", 90, 60), line("2026-01-11", "Old pizza", 90, -45), line("2026-02-10", "Dinner", 90, 60)];
    expect(previewSharedImport(db, inputOf(lines))).toMatchObject({ comesOff: 6_000, paidByMe: 1, adds: 4_500, paidByOthers: 1, beforeHistory: 1, splitwise: { balance: 7_500, before: 6_000, paybacks: 0 } });
    load(db, lines);
    const old = () => find(db, "Old dinner");
    expect(old()).toMatchObject({ amount: 6_000, flow: "internal", flags: [], shared: { tracked: true, beforeHistory: true } });
    // What others paid is in no other total, so it counts whenever it was.
    expect(find(db, "Old pizza")).toMatchObject({ amount: -4_500, flow: "spending" });
    setSharedTracked(db, [idOf(db, "Old dinner")], false);
    expect(old()).toMatchObject({ amount: -3_000, flow: "spending", shared: { beforeHistory: false } });
    expect(setSharedTracked(db, [idOf(db, "Old dinner")], true).beforeHistory).toBe(1);
    expect(old()?.flow).toBe("internal");
    ingest(db, [card("4321", [pay("2026-01-02", -500, "OLDER")])], { now: NOW, judgePending: false });
    expect(old()).toMatchObject({ amount: 6_000, flow: "refund" });
  });

  it("Splitwise's own balance is explained by paybacks and what is older, and only for a new group in shekels", () => {
    const db = dbWith();
    const why = (lines: string[]) => previewSharedImport(db, inputOf(lines)).splitwise;
    const dinner = line("2026-02-01", "Dinner", 600, 400);
    expect(why([dinner])).toBeNull();
    expect(why([dinner, settled("2026-02-03", 300)])).toEqual({ balance: 10_000, before: 0, paybacks: -30_000 });
    expect(why([dinner, settled("2026-02-03", 300), line("2026-02-04", "Taxi", 20, 10, "CHF")])).toBeNull();
    load(db, [dinner]);
    expect(why([dinner, settled("2026-02-03", 300)])).toBeNull();
  });

  it("with no bank or card history nothing I paid can be in it", () => {
    const db = newDb();
    load(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-05", "Pizza", 200, -100)], { startDate: "2026-01-01" });
    expect(find(db, "Dinner")?.flow).toBe("internal");
    expect(periodSummary(db, YEAR).spending).toBe(10_000);
  });

  it("a foreign one I paid waits for a rate, then follows it", () => {
    const db = dbWith();
    const { accountId, waiting, comesOff } = load(db, [line("2026-02-01", "Hotel", 200, 100, "CHF")]);
    expect([waiting, comesOff]).toEqual([1, 0]);
    expect(find(db, "Hotel")).toMatchObject({ amount: 0, originalAmount: 10_000, originalCurrency: "CHF" });
    expect(listSharedGroups(db)[0]?.currencies[0]?.waiting).toBe(1);
    setSharedRate(db, accountId, "CHF", 42_000);
    expect(find(db, "Hotel")).toMatchObject({ amount: 42_000, flow: "refund" });
    expect(listSharedGroups(db)[0]?.currencies[0]?.waiting).toBe(0);
  });

  it("rules sort what I paid too", () => {
    const db = dbWith();
    const food = categoryId(db, "Food");
    createRule(db, {
      name: "Dinner", enabled: true, join: "all", setCategoryId: food, setExcluded: null,
      conditions: [{ kind: "text", field: "description", mode: "contains", values: ["Dinner"] }],
    });
    load(db, [line("2026-02-01", "Big dinner", 600, 400)]);
    expect(find(db, "Big dinner")).toMatchObject({ categoryId: food, categorySource: "rule", flow: "refund" });
  });

  it("the preview says what will come off, and the import does that", () => {
    const db = dbWith();
    const lines = [line("2026-02-01", "Dinner", 600, 400), line("2026-02-02", "Taxi", 50, 25), line("2026-02-05", "Pizza", 200, -100)];
    const before = spending(db);
    expect(previewSharedImport(db, inputOf(lines))).toMatchObject({ comesOff: 42_500, paidByMe: 2 });
    load(db, lines);
    expect(spending(db)).toBe(before - 42_500 + 10_000);
    // Only new ones are said again.
    expect(previewSharedImport(db, inputOf([...lines, line("2026-02-09", "Tea", 20, 10)]))).toMatchObject({ comesOff: 1_000, paidByMe: 1 });
  });
});

describe("paybacks", () => {
  it("links a clear one, sent or received, and never writes on the bank row", () => {
    const db = dbWith(pay("2026-02-20", -10_000, "OUT"), pay("2026-02-25", 40_000, "IN"));
    const before = snapshot(db);
    load(db, [settled("2026-02-19", -100), settled("2026-02-27", 400)]);
    expect(snapshot(db).slice(0, before.length)).toEqual(before);
    for (const name of ["OUT", "IN"]) expect(find(db, name)).toMatchObject({ flow: "internal", counted: 0, flags: [] });
    expect([spending(db), income(db)]).toEqual([0, 0]);
  });

  it("links one that is synced after the import", () => {
    const db = dbWith();
    load(db, [settled("2026-02-19", 400)]);
    // Until then it is shown as not counted.
    expect(find(db, "Settle-up")).toMatchObject({ flow: "internal", amount: 40_000 });
    add(db, pay("2026-02-20", 40_000, "BIT"));
    expect(find(db, "BIT")?.match?.kind).toBe("payment");
    expect(find(db, "Settle-up")).toBeUndefined();
  });

  it("guesses nothing when two fit, the money goes the other way, or it is over a week away", () => {
    const db = dbWith(pay("2026-02-20", 40_000, "A"), pay("2026-02-21", 40_000, "B"), pay("2026-02-20", -30_000, "WRONG WAY"), pay("2026-02-28", 20_000, "LATE"));
    expect(load(db, [settled("2026-02-19", 400), settled("2026-02-20", 300), settled("2026-02-20", 200)])).toMatchObject({ paybacks: 0 });
    expect(listTransactions(db).some((r) => r.match)).toBe(false);
    expect(income(db)).toBe(100_000);
  });

  it("the user picks the settle-up for a line, of any amount, and Undo takes it back", () => {
    const db = dbWith(pay("2026-02-20", 35_000, "BIT"), pay("2026-02-20", -35_000, "OUT"));
    load(db, [settled("2026-02-19", 400), line("2026-02-01", "Dinner", 600, 400)]);
    const [open] = settleUps(db);
    expect(open).toMatchObject({ group: "Flat", date: "2026-02-19", money: 40_000, currency: "ILS" });
    const id = open?.id as number;
    for (const bankId of [idOf(db, "OUT"), idOf(db, "Dinner"), id, 9_999]) expect(() => matchShared(db, id, bankId), String(bankId)).toThrow();
    expect(() => matchShared(db, idOf(db, "Dinner"), idOf(db, "BIT"))).toThrow();
    const { before } = matchShared(db, id, idOf(db, "BIT"));
    expect(find(db, "BIT")).toMatchObject({ flow: "internal", counted: 0 });
    expect(settleUps(db)).toEqual([]);
    expect(() => matchShared(db, id, idOf(db, "BIT"))).toThrow();
    restoreSharedMatches(db, before);
    expect(find(db, "BIT")).toMatchObject({ flow: "income", counted: 35_000 });
  });

  it("a line the user frees does not go to the next settle-up that fits, and Undo puts everything back", () => {
    const db = dbWith(pay("2026-02-10", 40_000, "BIT"));
    load(db, [line("2026-02-01", "Dinner", 1600, 800), settled("2026-02-09", 400), settled("2026-02-11", 400)]);
    const first = settleUps(db).find((s) => s.date === "2026-02-09")?.id as number;
    matchShared(db, first, idOf(db, "BIT"));
    const before = snapshot(db);
    const undo = unmatchShared(db, first).before;
    expect(find(db, "BIT")).toMatchObject({ flow: "income", counted: 40_000 });
    expect(find(db, "BIT")?.match).toBeUndefined();
    refreshShared(db);
    expect(income(db)).toBe(40_000);
    restoreSharedMatches(db, undo);
    expect(find(db, "BIT")?.match?.id).toBe(first);
    expect(snapshot(db)).toEqual(before);
  });

  it("a link ends when an edit makes the money go the other way, or no longer fit one CoinLeak made itself", () => {
    const lines = [line("2026-02-01", "Dinner", 1600, 800), settled("2026-02-10", 400)];
    const cash = (amount: number, description: string) => ({ date: "2026-02-10", amount, description, categoryId: null, note: null });
    for (const amount of [-5_000, 35_000]) {
      const db = dbWith();
      const { id } = addManualTransaction(db, cash(40_000, "Cash back"), NOW);
      load(db, lines);
      expect(find(db, "Cash back")).toMatchObject({ flow: "internal", counted: 0 });
      editManualTransaction(db, id, cash(amount, "Vegetables"), NOW);
      expect(find(db, "Vegetables")).toMatchObject({ amount, counted: amount });
      expect(find(db, "Vegetables")?.match).toBeUndefined();
    }
    // The user's own choice may be of another amount, but not of money the other way.
    const db = dbWith();
    const { id } = addManualTransaction(db, cash(35_000, "Cash back"), NOW);
    load(db, lines);
    matchShared(db, settleUps(db)[0]?.id as number, id);
    editManualTransaction(db, id, cash(34_000, "Cash back"), NOW);
    expect(find(db, "Cash back")?.counted).toBe(0);
    editManualTransaction(db, id, cash(-34_000, "Cash back"), NOW);
    expect(find(db, "Cash back")?.counted).toBe(-34_000);
  });

  it("one the user took apart stays apart, and Undo of that links it again", () => {
    const db = dbWith(pay("2026-02-20", 40_000, "BIT"));
    load(db, [settled("2026-02-19", 400)]);
    const { before } = unmatchShared(db, find(db, "BIT")?.match?.id as number);
    add(db, pay("2026-02-25", -1, "NEW"));
    load(db, [settled("2026-02-19", 400)]);
    expect(find(db, "BIT")).toMatchObject({ flow: "income", counted: 40_000 });
    expect(() => unmatchShared(db, before[0]?.id as number)).toThrow();
    restoreSharedMatches(db, before);
    expect(find(db, "BIT")?.flow).toBe("internal");
  });
});

describe("matches made by an earlier version stay", () => {
  it("the payment counts as my share and the expense is not listed", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    const { accountId } = load(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-05", "Pizza", 200, -100)]);
    oldMatch(db, "Dinner", "RESTAURANT");
    expect(find(db, "RESTAURANT")).toMatchObject({ counted: -20_000, match: { description: "Dinner" } });
    expect(find(db, "Dinner")).toBeUndefined();
    expect(listTransactions(db, { accountIds: [accountId] }).map((r) => r.description)).toEqual(["Pizza", "RESTAURANT"]);
    expect(listTransactionsWithDays(db).days.find((d) => d.date === "2026-02-01")?.spent).toBe(20_000);
    const csv = exportTransactionsCsv(db).text.split("\r\n").find((l) => l.includes("RESTAURANT"));
    expect(csv).toContain("-600.00");
    expect(csv?.endsWith(",-200.00")).toBe(true);
    // An edit on Splitwise changes the share.
    load(db, [line("2026-02-01", "Dinner", 600, 300), line("2026-02-05", "Pizza", 200, -100)]);
    expect(find(db, "RESTAURANT")?.counted).toBe(-30_000);
  });

  it("undone, the expense is a row again and the total is the same", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    load(db, [line("2026-02-01", "Dinner", 600, 400)]);
    oldMatch(db, "Dinner", "RESTAURANT");
    expect(spending(db)).toBe(20_000);
    expect(listSharedGroups(db)[0]).toMatchObject({ adds: 0, comesOff: 40_000 });
    const { before } = unmatchShared(db, find(db, "RESTAURANT")?.match?.id as number);
    expect(find(db, "RESTAURANT")?.counted).toBe(-60_000);
    expect(listSharedGroups(db)[0]).toMatchObject({ adds: 0, comesOff: 40_000 });
    expect(find(db, "Dinner")?.amount).toBe(40_000);
    expect(spending(db)).toBe(20_000);
    restoreSharedMatches(db, before);
    expect(find(db, "RESTAURANT")?.counted).toBe(-20_000);
  });

  it("a pending charge that settles at another price splits the new price", () => {
    const foreign = { originalAmount: -20_000, originalCurrency: "CHF" };
    const db = dbWith(pay("2026-02-01", 0, "HOTEL", { ...foreign, status: "pending" }));
    load(db, [line("2026-02-01", "Hotel", 200, 100, "CHF")]);
    oldMatch(db, "Hotel", "HOTEL");
    add(db, pay("2026-02-01", -80_000, "HOTEL", { ...foreign, status: "completed" }));
    expect(find(db, "HOTEL")).toMatchObject({ amount: -80_000, counted: -40_000 });
  });

  it("answers do too: less spending from before the history, and paid in cash", () => {
    const db = dbWith();
    ingest(db, [card("4321", [pay("2026-02-01", -500, "CARD")])], { now: NOW, judgePending: false });
    load(db, [line("2026-01-10", "Old rent", 90, 90), line("2026-02-10", "Kiosk", 90, 60)]);
    restoreSharedMatches(db, [
      { id: idOf(db, "Old rent"), bankId: null, matching: "own", moneyBack: true },
      { id: idOf(db, "Kiosk"), bankId: null, matching: "own", moneyBack: false },
    ]);
    expect(find(db, "Old rent")).toMatchObject({ amount: 9_000, flow: "refund", shared: { tracked: true, beforeHistory: false } });
    expect(find(db, "Kiosk")).toMatchObject({ amount: -3_000, flow: "spending" });
  });

  it("opening such a file works its rows out again, and only once", () => {
    const db = dbWith();
    load(db, [line("2026-02-01", "Dinner", 600, 400)]);
    // As the earlier version left an expense nobody answered.
    db.exec("UPDATE transactions SET amount = -20000, internal = 1 WHERE description = 'Dinner'");
    const changes = () => (db.prepare("SELECT total_changes() AS n").get() as { n: number }).n;
    refreshShared(db);
    expect(find(db, "Dinner")).toMatchObject({ amount: 40_000, flow: "refund" });
    const after = changes();
    refreshShared(db);
    expect(changes()).toBe(after);
  });
});

describe("when the group or the bank changes", () => {
  it("a trashed payment keeps its match; once deleted, the expense is a row again", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    load(db, [line("2026-02-01", "Dinner", 600, 400)]);
    oldMatch(db, "Dinner", "RESTAURANT");
    const id = idOf(db, "RESTAURANT");
    trashTransactions(db, [id]);
    expect(find(db, "Dinner")).toBeUndefined();
    restoreTransactions(db, [id]);
    expect(spending(db)).toBe(20_000);
    trashTransactions(db, [id]);
    emptyTrash(db);
    expect(find(db, "Dinner")?.shared?.tracked).toBe(true);
  });

  it("a settle-up that left the group gives its bank line back", () => {
    const db = dbWith(pay("2026-02-20", 40_000, "BIT"));
    load(db, [settled("2026-02-20", 400), line("2026-02-09", "Other", 10, -5)]);
    expect(income(db)).toBe(0);
    load(db, [line("2026-02-09", "Other", 10, -5)]);
    expect(find(db, "BIT")).toMatchObject({ flow: "income", counted: 40_000 });
  });

  it("removing the group puts every total back", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"), pay("2026-02-20", 40_000, "BIT"));
    const before = { rows: snapshot(db), summary: periodSummary(db, YEAR), list: listTransactions(db) };
    const { accountId } = load(db, [line("2026-02-01", "Dinner", 600, 400), settled("2026-02-20", 400)]);
    removeSharedGroup(db, accountId);
    expect({ rows: snapshot(db), summary: periodSummary(db, YEAR), list: listTransactions(db) }).toEqual(before);
  });
});

describe("the arithmetic", () => {
  it("never counts more than was paid, or money in", () => {
    const e = { kind: "expense", currency: "ILS", net: 400, paid: 600 } as const;
    const paid = (amount: number) => ({ amount, originalAmount: null, originalCurrency: null });
    expect(countedOf(e, paid(-600))).toBe(-200);
    expect(countedOf({ ...e, net: 600 }, paid(-600))).toBe(0);
    expect(countedOf({ ...e, paid: null }, paid(-300))).toBe(0);
    expect(countedOf({ ...e, paid: null, currency: "CHF" }, paid(-300))).toBeNull();
  });

  it("rounds the same way for money in and out", () => {
    expect(toShekels(105, 42_123)).toBe(442);
    expect(toShekels(-105, 42_123)).toBe(-442);
    expect(toShekels(-1, 5_000)).toBe(-1);
    expect(toShekels(0, 42_000)).toBe(0);
    expect(toShekels(-500, null)).toBe(0);
  });
});
