// Spec 66: a row on another day, and every sync that brings it again.

import { describe, expect, it } from "vitest";
import type { ScrapedTransaction } from "@shared/types";
import type { Db } from "../db";
import { importShared } from "../import/shared";
import { sharedCandidates } from "../import/shared-links";
import { bank, card, idOf, newDb, NOW, txn } from "../testing/ledger";
import { addManualTransaction, exportTransactionsCsv, ingest, listTransactions, listTransactionsWithDays, periodSummary, updateTransactions } from ".";

const JAN = { from: "2026-01-01", to: "2026-01-31" };
const FEB = { from: "2026-02-01", to: "2026-02-28" };
const LATER = new Date("2026-03-20T10:00:00Z");
const sync = (db: Db, rows: ScrapedTransaction[]) => ingest(db, [bank(rows)], { now: NOW });
const shop = txn({ date: "2026-01-30", amount: -5_000, description: "SHOP" });
const rowsOf = (db: Db, description: string) => listTransactions(db).filter((r) => r.description === description);

describe("moving a row to another day", () => {
  it("counts it there, everywhere, and remembers the bank's day", () => {
    const db = newDb();
    sync(db, [shop]);
    updateTransactions(db, [idOf(db, "SHOP")], { date: "2026-02-03" }, LATER);
    expect(rowsOf(db, "SHOP")).toMatchObject([{ date: "2026-02-03", originalDate: "2026-01-30" }]);
    expect(periodSummary(db, JAN).spending).toBe(0);
    expect(periodSummary(db, FEB).spending).toBe(5_000);
    expect(listTransactions(db, JAN)).toEqual([]);
    expect(listTransactionsWithDays(db, FEB).days).toEqual([{ date: "2026-02-03", spent: 5_000, income: 0 }]);
    expect(exportTransactionsCsv(db).text).toContain("2026-02-03");
  });

  it("is not added again by a sync that overlaps, and stays where the user put it", () => {
    const db = newDb();
    sync(db, [shop, shop]);
    const [first] = rowsOf(db, "SHOP");
    updateTransactions(db, [first?.id as number], { date: "2026-02-03" }, LATER);
    expect(sync(db, [shop, shop])).toMatchObject({ newRows: 0 });
    expect(rowsOf(db, "SHOP").map((r) => r.date)).toEqual(["2026-02-03", "2026-01-30"]);
  });

  it("does not hide a real purchase on the day it was moved to", () => {
    const db = newDb();
    sync(db, [shop]);
    updateTransactions(db, [idOf(db, "SHOP")], { date: "2026-02-03" }, LATER);
    expect(sync(db, [shop, { ...shop, date: "2026-02-03" }])).toMatchObject({ newRows: 1 });
  });

  it("a pending charge still settles, with another amount and day, and stays put", () => {
    const db = newDb();
    const pending = txn({ date: "2026-01-30", amount: -5_000, description: "SHOP", status: "pending" });
    ingest(db, [card("4321", [pending])], { now: NOW });
    updateTransactions(db, [idOf(db, "SHOP")], { date: "2026-02-20" }, LATER);
    ingest(db, [card("4321", [{ ...pending, date: "2026-01-31", amount: -5_100, status: "completed" }])], { now: NOW });
    expect(rowsOf(db, "SHOP")).toMatchObject([{ date: "2026-02-20", originalDate: "2026-01-31", amount: -5_100, status: "completed" }]);
  });

  it("a Splitwise expense is not added again by the next spreadsheet, nor by one where its amount changed", () => {
    const db = newDb();
    sync(db, [shop]);
    const file = (cost: number) =>
      [
        "Date,Description,Category,Cost,Currency,Dana Test,Omer Sample",
        `2026-01-31,City tax,Rent,${cost}.00,ILS,-${cost / 2}.00,${cost / 2}.00`,
        `2026-03-01,Total balance, , ,ILS,-${cost / 2}.00,${cost / 2}.00`,
      ].join("\n");
    const load = (cost: number) => importShared(db, { text: file(cost), me: "Dana Test", group: "Flat", startDate: null, categories: [], rates: [] }, NOW);
    load(300);
    updateTransactions(db, [idOf(db, "City tax")], { date: "2026-02-01" }, LATER);
    expect(load(300)).toMatchObject({ added: 0, removed: 0, same: 1 });
    expect(load(400)).toMatchObject({ added: 0, removed: 0, changed: 1 });
    expect(rowsOf(db, "City tax")).toMatchObject([{ date: "2026-02-01", originalDate: "2026-01-31", amount: -20_000 }]);
    expect(periodSummary(db, FEB).spending).toBe(20_000);
  });

  it("goes back to the bank's day, and moving it to that day is no move", () => {
    const db = newDb();
    sync(db, [shop]);
    const id = idOf(db, "SHOP");
    for (const date of [null, "2026-01-30"]) {
      updateTransactions(db, [id], { date: "2026-02-03" }, LATER);
      updateTransactions(db, [id], { date }, LATER);
      expect(rowsOf(db, "SHOP")).toMatchObject([{ date: "2026-01-30", originalDate: null }]);
    }
  });

  it("refuses a day that is none, a month still to come, and a cash row", () => {
    const db = newDb();
    sync(db, [shop]);
    const id = idOf(db, "SHOP");
    for (const date of ["2026-02-30", "soon", "2026-04-01"]) expect(() => updateTransactions(db, [id], { date }, LATER)).toThrow();
    updateTransactions(db, [id], { date: "2026-03-31" }, LATER);
    const cash = addManualTransaction(db, { date: "2026-02-01", amount: -100, description: "Cash", categoryId: null, note: null }, NOW);
    expect(() => updateTransactions(db, [cash.id], { date: "2026-02-02" }, LATER)).toThrow();
  });

  it("is still matched to Splitwise by the bank's day, and says where it is shown", () => {
    const db = newDb();
    sync(db, [shop]);
    const text = [
      "Date,Description,Category,Cost,Currency,Dana Test,Omer Sample",
      "2026-01-30,Food,General,50.00,ILS,25.00,-25.00",
      "2026-03-01,Total balance, , ,ILS,25.00,-25.00",
    ].join("\n");
    importShared(db, { text, me: "Dana Test", group: "Flat", startDate: null, categories: [], rates: [] }, NOW);
    updateTransactions(db, [idOf(db, "SHOP")], { date: "2026-03-10" }, LATER);
    expect(sharedCandidates(db, idOf(db, "Food"))).toMatchObject([{ date: "2026-01-30", shownOn: "2026-03-10", exact: true }]);
  });
});
