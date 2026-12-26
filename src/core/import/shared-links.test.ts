import { describe, expect, it } from "vitest";
import type { ScrapedTransaction, SharedImportInput, TransactionRow } from "@shared/types";
import type { Db } from "../db";
import {
  addManualTransaction,
  emptyTrash,
  exportTransactionsCsv,
  ingest,
  listTransactions,
  listTransactionsWithDays,
  periodSummary,
  restoreTransactions,
  setInternalByUser,
  trashTransactions,
  updateTransactions,
} from "../ledger";
import { flagsOf, flowOf } from "../ledger/flow";
import { countedOf, toShekels } from "../ledger/shared-match";
import { bank, card, categoryId, idOf, newDb, NOW, snapshot, txn } from "../testing/ledger";
import { importShared, removeSharedGroup } from "./shared";
import { linkShared, setSharedOwn, sharedCandidates, unlinkShared } from "./shared-links";

const YEAR = { from: "2026-01-01", to: "2026-12-31" };

/** One line of a two person export: `net` is mine. */
const line = (date: string, what: string, cost: number, net: number, currency = "ILS", category = "General"): string =>
  [date, what, category, cost.toFixed(2), currency, net.toFixed(2), (-net).toFixed(2)].join(",");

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

function put(db: Db, lines: string[], rates: SharedImportInput["rates"] = []) {
  return importShared(db, { text: file(lines), me: "Dana Test", group: "Flat", startDate: null, categories: [], rates }, NOW);
}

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

describe("matching what I paid (spec 65)", () => {
  it("the whole story counts as my share: a dinner, one a friend paid, and the settle-up between them", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"), pay("2026-02-20", 30_000, "BIT"));
    updateTransactions(db, [idOf(db, "BIT")], { categoryId: categoryId(db, "Groceries") });
    put(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-05", "Pizza", 200, -100), line("2026-02-19", "Omer paid Dana", 300, -300, "ILS", "Payment")]);
    expect(spending(db)).toBe(30_000);
    expect(income(db)).toBe(0);
    expect(find(db, "BIT")).toMatchObject({ flow: "internal", counted: 0, amount: 30_000, match: { kind: "payment" } });
    expect(find(db, "Settle-up")).toBeUndefined();
    expect(find(db, "RESTAURANT")).toMatchObject({ counted: -20_000, match: { description: "Dinner" } });
  });

  it("matches a settle-up I sent", () => {
    const db = dbWith(pay("2026-02-20", -10_000, "BIT"));
    put(db, [line("2026-02-05", "Pizza", 200, -100), line("2026-02-19", "Dana paid Omer", 100, 100, "ILS", "Payment")]);
    expect(find(db, "BIT")).toMatchObject({ flow: "internal", counted: 0 });
    expect(spending(db)).toBe(10_000);
  });

  it("matches cash typed by hand and a card, whichever comes first", () => {
    const db = dbWith();
    put(db, [line("2026-02-01", "Dinner", 60, 30), line("2026-02-08", "Taxi", 40, 20)]);
    expect(find(db, "Dinner")?.flags).toEqual(["shared_payment"]);
    addManualTransaction(db, { date: "2026-02-01", amount: -6_000, description: "cash", categoryId: null, note: null }, NOW);
    ingest(db, [card("1234", [pay("2026-02-08", -4_000, "CAB")])], { now: NOW });
    expect(find(db, "cash")?.counted).toBe(-3_000);
    expect(find(db, "CAB")?.counted).toBe(-2_000);
    expect(find(db, "Dinner")).toBeUndefined();
  });

  it("asks when several payments fit, or several expenses fit one payment, and counts neither twice", () => {
    const db = dbWith(pay("2026-02-01", -5_000, "A"), pay("2026-02-02", -5_000, "B"), pay("2026-02-10", -7_000, "C"));
    const done = put(db, [line("2026-02-02", "Lunch", 50, 25), line("2026-02-10", "Drinks", 70, 35), line("2026-02-11", "Snacks", 70, 35)]);
    expect(done).toMatchObject({ matched: 0, asking: 3 });
    expect(spending(db)).toBe(17_000);
    expect(listTransactions(db, { needsReview: true }).filter((r) => r.shared).map((r) => r.description)).toEqual(["Snacks", "Drinks", "Lunch"]);
  });

  it("looks from 14 days before to 3 days after", () => {
    const lines = [line("2026-02-20", "Dinner", 60, 30)];
    for (const [day, found] of [["2026-02-05", false], ["2026-02-06", true], ["2026-02-23", true], ["2026-02-24", false]] as const) {
      const db = dbWith(pay(day, -6_000, "X"));
      put(db, lines);
      expect(find(db, "X")?.match !== undefined, day).toBe(found);
    }
  });

  it("leaves alone card bills, ignored rows and installments", () => {
    const db = dbWith(pay("2026-02-01", -6_000, "X"), pay("2026-02-02", -8_000, "Y", { installment: { number: 1, total: 3 } }));
    updateTransactions(db, [idOf(db, "X")], { excluded: true });
    put(db, [line("2026-02-01", "Dinner", 60, 30), line("2026-02-02", "Sofa", 80, 40)]);
    expect(listTransactions(db).some((r) => r.match)).toBe(false);
    // Counting it again lets it match.
    updateTransactions(db, [idOf(db, "X")], { excluded: false });
    expect(find(db, "X")?.counted).toBe(-3_000);
    setInternalByUser(db, [idOf(db, "Y")], true);
    expect(find(db, "Y")?.match).toBeUndefined();
  });

  it("a foreign purchase keeps the shekels of its card, split like the expense", () => {
    const db = dbWith(pay("2026-02-01", -84_210, "HOTEL", { originalAmount: -20_000, originalCurrency: "CHF" }));
    put(db, [line("2026-02-01", "Hotel", 200, 100, "CHF"), line("2026-02-02", "Dinner", 80, -40, "CHF")]);
    expect(find(db, "HOTEL")?.counted).toBe(-42_105);
    expect(find(db, "Dinner")?.amount).toBe(-16_842);
  });

  it("a pending charge that settles at another price keeps its match and splits the new price", () => {
    const foreign = { originalAmount: -20_000, originalCurrency: "CHF" };
    const db = dbWith(pay("2026-02-01", 0, "HOTEL", { ...foreign, status: "pending" }));
    put(db, [line("2026-02-01", "Hotel", 200, 100, "CHF")]);
    expect(find(db, "HOTEL")?.counted).toBe(0);
    add(db, pay("2026-02-01", -80_000, "HOTEL", { ...foreign, status: "completed" }));
    expect(find(db, "HOTEL")).toMatchObject({ amount: -80_000, counted: -40_000 });
  });

  it("the days, the CSV file and the summary all add up the share", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    put(db, [line("2026-02-01", "Dinner", 600, 400)]);
    expect(listTransactionsWithDays(db).days.find((d) => d.date === "2026-02-01")?.spent).toBe(20_000);
    expect(periodSummary(db, YEAR).byParent.reduce((t, c) => t + c.amount, 0)).toBe(20_100);
    const csv = exportTransactionsCsv(db).text.split("\r\n").find((l) => l.includes("RESTAURANT"));
    expect(csv).toContain("-600.00");
    expect(csv?.endsWith(",-200.00")).toBe(true);
  });

  it("never writes on a bank row", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"), pay("2026-02-20", 40_000, "BIT"));
    const before = snapshot(db);
    put(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-20", "x", 400, -400, "ILS", "Payment")]);
    expect(snapshot(db).slice(0, before.length)).toEqual(before);
  });

  it("the flow and the flag agree with flowOf and flagsOf", () => {
    const db = dbWith(pay("2026-02-20", 40_000, "BIT"));
    put(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-20", "x", 400, -400, "ILS", "Payment")]);
    const facts = { trashed: false, gone: false, goneCounted: false, excluded: false, categoryKind: null, categoryId: null, categorySource: null, possibleCardBill: false };
    const bit = { ...facts, amount: 40_000, internal: false, settleUp: true, needsPayment: false };
    expect(find(db, "BIT")).toMatchObject({ flow: flowOf(bit), flags: flagsOf(bit) });
    const dinner = { ...facts, amount: -20_000, internal: true, settleUp: false, needsPayment: true };
    expect(find(db, "Dinner")).toMatchObject({ flow: flowOf(dinner), flags: flagsOf(dinner) });
    expect(flagsOf(dinner)).toEqual(["shared_payment"]);
  });
});

describe("when the group or the bank changes", () => {
  it("an edited expense changes the share; one that left gives the payment back in full", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    put(db, [line("2026-02-01", "Dinner", 600, 400)]);
    put(db, [line("2026-02-01", "Dinner", 600, 300)]);
    expect(find(db, "RESTAURANT")?.counted).toBe(-30_000);
    put(db, [line("2026-02-09", "Other", 10, -5)]);
    expect(find(db, "RESTAURANT")).toMatchObject({ counted: -60_000 });
    expect(find(db, "Dinner")?.flow).toBe("gone");
    put(db, [line("2026-02-01", "Dinner", 600, 400)]);
    expect(find(db, "RESTAURANT")?.counted).toBe(-20_000);
  });

  it("a trashed payment counts nowhere and comes back matched; once deleted, the expense asks", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    put(db, [line("2026-02-01", "Dinner", 600, 400)]);
    const id = idOf(db, "RESTAURANT");
    trashTransactions(db, [id]);
    expect(spending(db)).toBe(0);
    expect(find(db, "Dinner")).toBeUndefined();
    restoreTransactions(db, [id]);
    expect(spending(db)).toBe(20_000);
    trashTransactions(db, [id]);
    emptyTrash(db);
    expect(find(db, "Dinner")?.flags).toEqual(["shared_payment"]);
  });

  it("removing the group puts every total back", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"), pay("2026-02-20", 40_000, "BIT"));
    const before = { rows: snapshot(db), summary: periodSummary(db, YEAR), list: listTransactions(db) };
    const { accountId } = put(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-20", "x", 400, -400, "ILS", "Payment")]);
    removeSharedGroup(db, accountId);
    expect({ rows: snapshot(db), summary: periodSummary(db, YEAR), list: listTransactions(db) }).toEqual(before);
  });
});

describe("what the user decides", () => {
  it("offers the nearest amounts first, only money the right way, and links one", () => {
    const db = dbWith(
      pay("2026-02-01", -5_000, "SAME FAR"),
      pay("2026-02-03", -5_000, "SAME NEAR"),
      pay("2026-02-02", -5_500, "WITH TIP"),
      pay("2026-02-02", 5_000, "MONEY IN"),
      pay("2025-11-02", -5_000, "TOO OLD"),
    );
    put(db, [line("2026-02-03", "Lunch", 50, 25)]);
    const id = idOf(db, "Lunch");
    expect(sharedCandidates(db, id).map((r) => r.description)).toEqual(["SAME NEAR", "SAME FAR", "WITH TIP", "FEE"]);
    // The tip is shared like the rest.
    linkShared(db, id, idOf(db, "WITH TIP"));
    expect(find(db, "WITH TIP")?.counted).toBe(-2_750);
    expect(() => linkShared(db, id, idOf(db, "SAME NEAR"))).toThrow();
  });

  it("an undone match stays undone, whatever runs after", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    const lines = [line("2026-02-01", "Dinner", 600, 400)];
    put(db, lines);
    const bankId = idOf(db, "RESTAURANT");
    const { sharedId } = unlinkShared(db, bankId);
    put(db, lines);
    add(db, pay("2026-02-25", -1, "NEW"));
    expect(find(db, "RESTAURANT")?.counted).toBe(-60_000);
    expect(find(db, "Dinner")?.flags).toEqual(["shared_payment"]);
    linkShared(db, sharedId, bankId);
    expect(find(db, "RESTAURANT")?.counted).toBe(-20_000);
    expect(() => unlinkShared(db, sharedId)).toThrow();
  });

  it("'not in CoinLeak' counts the share on the Splitwise row, until it is matched", () => {
    const db = dbWith();
    put(db, [line("2026-02-01", "Dinner", 600, 400)]);
    const id = idOf(db, "Dinner");
    expect(spending(db)).toBe(0);
    setSharedOwn(db, id, true);
    expect(find(db, "Dinner")).toMatchObject({ amount: -20_000, flow: "spending", flags: [] });
    expect(spending(db)).toBe(20_000);
    // A payment that shows up later is not taken without asking.
    add(db, pay("2026-02-01", -60_000, "RESTAURANT"));
    expect(find(db, "RESTAURANT")?.match).toBeUndefined();
    linkShared(db, id, idOf(db, "RESTAURANT"));
    expect(spending(db)).toBe(20_000);
    unlinkShared(db, idOf(db, "RESTAURANT"));
    setSharedOwn(db, id, false);
    expect(find(db, "Dinner")?.flags).toEqual(["shared_payment"]);
  });

  it("with several payers, the payment says what I paid", () => {
    const db = dbWith(pay("2026-02-01", -50_000, "MY PART"));
    const text = [
      "Date,Description,Category,Cost,Currency,Dana Test,Omer Sample,Rona Example",
      "2026-02-01,Sofa,Furniture,900.00,ILS,200.00,100.00,-300.00",
      "2026-03-31,Total balance, , ,ILS,200.00,100.00,-300.00",
    ].join("\n");
    importShared(db, { text, me: "Dana Test", group: "Flat", startDate: null, categories: [], rates: [] }, NOW);
    const id = idOf(db, "Sofa");
    expect(find(db, "Sofa")).toMatchObject({ flags: ["shared_payment"], shared: { shareKnown: false } });
    expect(() => setSharedOwn(db, id, true)).toThrow();
    linkShared(db, id, idOf(db, "MY PART"));
    expect(find(db, "MY PART")?.counted).toBe(-30_000);
  });

  it("refuses rows that are not an open expense or a free payment", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"), pay("2026-02-02", -3_000, "Z"));
    put(db, [line("2026-02-05", "Pizza", 200, -100), line("2026-02-06", "Lunch", 50, 25)]);
    expect(() => sharedCandidates(db, idOf(db, "Pizza"))).toThrow();
    expect(() => sharedCandidates(db, idOf(db, "Z"))).toThrow();
    expect(() => linkShared(db, idOf(db, "Lunch"), idOf(db, "Pizza"))).toThrow();
    expect(() => linkShared(db, idOf(db, "Lunch"), 9_999)).toThrow();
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
