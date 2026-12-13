// Spec 59: a pending charge the bank stopped reporting, counted anyway by the
// user. What it adds to the totals, what may be asked, and what a later
// download does with the choice.

import { describe, expect, it } from "vitest";
import { CodedError } from "@shared/errors";
import { NOW, card, categoryId, idOf, newDb, stored, txn } from "../testing/ledger";
import type { Db } from "../db";
import { updateTransactions } from "./edits";
import { exportTransactionsCsv } from "./export-csv";
import { ingest } from "./ingest";
import { listTransactions, monthSummary } from "./queries";

const LATER = new Date("2026-04-02T09:00:00Z");
const pending = txn({ date: "2026-03-20", amount: -10000, description: "חנות ספורט", status: "pending" });

/** A pending card charge that the next download no longer has, and one ordinary purchase. */
function droppedCharge(): { db: Db; id: number; other: number } {
  const db = newDb();
  const other = txn({ date: "2026-03-05", amount: -3000, description: "מכולת" });
  ingest(db, [card("4321", [pending, other])], { now: NOW });
  ingest(db, [card("4321", [other])], { now: LATER, since: "2026-03-01" });
  return { db, id: idOf(db, "חנות ספורט"), other: idOf(db, "מכולת") };
}

const rowOf = (db: Db, id: number) => listTransactions(db).find((t) => t.id === id);

describe("counting a dropped charge", () => {
  it("is not counted until the user says so, then counts like any purchase", () => {
    const { db, id } = droppedCharge();
    expect(rowOf(db, id)).toMatchObject({ flow: "gone", status: "gone", dropped: true, flags: ["gone"] });
    expect(monthSummary(db, "2026-03").spending).toBe(3000);

    expect(updateTransactions(db, [id], { goneCounted: true })).toEqual({ updated: 1 });
    // Still marked as dropped, and the only flag left is the ordinary one.
    expect(rowOf(db, id)).toMatchObject({ flow: "spending", status: "pending", dropped: true, flags: ["uncategorized"] });
    expect(monthSummary(db, "2026-03").spending).toBe(13000);

    updateTransactions(db, [id], { categoryId: categoryId(db, "Sports & Hobbies") });
    expect(rowOf(db, id)?.flags).toEqual([]);
    expect(monthSummary(db, "2026-03").needsReview).toBe(1); // the other purchase

    updateTransactions(db, [id], { goneCounted: false });
    expect(rowOf(db, id)).toMatchObject({ flow: "gone", dropped: true, flags: ["gone"] });
    expect(monthSummary(db, "2026-03").spending).toBe(3000);
  });

  it("is not listed as pending", () => {
    const { db, id } = droppedCharge();
    updateTransactions(db, [id], { goneCounted: true });
    expect(listTransactions(db, { pending: true })).toEqual([]);
    expect(listTransactions(db, { pending: false }).map((t) => t.id)).toContain(id);
  });

  it("shows in the CSV export as dropped, only once counted", () => {
    const { db, id } = droppedCharge();
    expect(exportTransactionsCsv(db).rows).toBe(1);
    updateTransactions(db, [id], { goneCounted: true });
    const { text, rows } = exportTransactionsCsv(db);
    expect(rows).toBe(2);
    expect(text.split("\r\n").find((l) => l.includes("חנות ספורט"))).toContain(",dropped,");
  });

  it("refuses a row the bank still reports, and then changes none", () => {
    const { db, id, other } = droppedCharge();
    const bad = new CodedError("BAD_REQUEST");
    expect(() => updateTransactions(db, [other], { goneCounted: true })).toThrow(bad);
    expect(() => updateTransactions(db, [id, other], { goneCounted: true })).toThrow(bad);
    expect(() => updateTransactions(db, [id, 999], { goneCounted: true })).toThrow(bad);
    expect(() => updateTransactions(db, [id], { goneCounted: 1 as unknown as boolean })).toThrow(bad);
    expect(stored(db, id).gone_counted).toBe(0);
    expect(stored(db, other).gone_counted).toBe(0);
  });

  it("works on several dropped rows at once", () => {
    const db = newDb();
    ingest(db, [card("4321", [pending, { ...pending, date: "2026-03-21", description: "ספרים" }])], { now: NOW });
    ingest(db, [card("4321", [])], { now: LATER, since: "2026-03-01" });
    const ids = [idOf(db, "חנות ספורט"), idOf(db, "ספרים")];
    expect(updateTransactions(db, ids, { goneCounted: true })).toEqual({ updated: 2 });
    expect(monthSummary(db, "2026-03").spending).toBe(20000);
  });

  it("stays as the user chose through syncs that do not have the row", () => {
    const { db, id } = droppedCharge();
    updateTransactions(db, [id], { goneCounted: true });
    ingest(db, [card("4321", [])], { now: LATER, since: "2026-03-01" });
    expect(stored(db, id)).toMatchObject({ gone_counted: 1, gone_at: LATER.toISOString() });
  });
});

describe("the bank reports a counted row again", () => {
  const cases = [
    ["still pending", pending],
    ["completed, unchanged", { ...pending, status: "completed" as const }],
    ["completed a day later for a little more (drift)", { ...pending, date: "2026-03-21", amount: -10150, status: "completed" as const }],
  ] as const;

  it.each(cases)("%s: a live row again, counted once", (_name, again) => {
    const { db, id, other } = droppedCharge();
    updateTransactions(db, [id], { goneCounted: true });
    ingest(db, [card("4321", [again])], { now: LATER, since: "2026-03-01" });

    expect(stored(db, id)).toMatchObject({ gone_at: null, gone_counted: 0 });
    expect(listTransactions(db).map((t) => t.id).sort()).toEqual([id, other].sort());
    expect(rowOf(db, id)).toMatchObject({ flow: "spending", dropped: false });
    expect(monthSummary(db, "2026-03").spending).toBe(3000 - again.amount);
  });
});
