// Spec 55: the patterns that guess Bit and PayBox from a bank line, what a sync
// does with them, and what the user's edits do. Everything here is made up.

import { describe, expect, it } from "vitest";
import { addManualTransaction } from "./cash";
import { updateTransactions } from "./edits";
import { ingest } from "./ingest";
import { PAID_WITH, applyPaidWith, guessPaidWith } from "./paid-with";
import { listTransactions } from "./queries";
import { NOW, bank, idOf, newDb, stored, txn } from "../testing/ledger";
import { CodedError } from "@shared/errors";

describe("the fixed list", () => {
  it("is the seven ways to pay, in order", () => {
    expect(PAID_WITH).toEqual(["cash", "bit", "paybox", "card", "transfer", "standing_order", "other"]);
  });
});

describe("guessPaidWith", () => {
  it("reads Bit in Hebrew and English, as a word of its own", () => {
    for (const line of ["העברה ב BIT", "העברה ב-BIT", "העברה מ-BIT", "bit", "Bit payment", "ביט", "העברה בביט", "מביט", "BIT העברה"]) {
      expect(guessPaidWith(line), line).toBe("bit");
    }
  });

  it("reads PayBox in Hebrew and English", () => {
    for (const line of ["PAYBOX", "paybox", "PayBox תשלום", "פייבוקס", "פיי בוקס", "בפייבוקס", "תשלום ב-PAYBOX"]) {
      expect(guessPaidWith(line), line).toBe("paybox");
    }
  });

  it("does not see Bit inside another word", () => {
    for (const line of ["הראל ביטוח", "מוביט", "ביטקוין", "BITCOIN", "BITSTAMP", "SUBIT", "ביטאון", "ביתן", "דביט"]) {
      expect(guessPaidWith(line), line).toBeNull();
    }
  });

  it("does not see PayBox inside another word", () => {
    for (const line of ["PAYBOXES", "MYPAYBOX", "פייבוקסים"]) expect(guessPaidWith(line), line).toBeNull();
  });

  it("ignores ordinary lines", () => {
    for (const line of ["שופרסל דיל", "משכורת", "", "   "]) expect(guessPaidWith(line), line).toBeNull();
  });
});

const paid = (db: ReturnType<typeof newDb>, description: string) => {
  const r = stored(db, idOf(db, description));
  return [r.paid_with, r.paid_with_source];
};

describe("a sync", () => {
  it("sets Bit and PayBox as a guess, and leaves other rows alone", () => {
    const db = newDb();
    ingest(
      db,
      [
        bank([
          txn({ date: "2026-03-01", amount: -4500, description: "העברה ב-BIT" }),
          txn({ date: "2026-03-02", amount: -8500, description: "PAYBOX" }),
          txn({ date: "2026-03-03", amount: -1000, description: "שופרסל" }),
          txn({ date: "2026-03-04", amount: -1200, description: "העברה", memo: "ביט" }),
        ]),
      ],
      { now: NOW },
    );
    expect(paid(db, "העברה ב-BIT")).toEqual(["bit", "auto"]);
    expect(paid(db, "PAYBOX")).toEqual(["paybox", "auto"]);
    expect(paid(db, "שופרסל")).toEqual([null, null]);
    expect(paid(db, "העברה")).toEqual(["bit", "auto"]);
  });

  it("never changes a value the user chose", () => {
    const db = newDb();
    const download = [bank([txn({ date: "2026-03-01", amount: -4500, description: "העברה ב-BIT" })])];
    ingest(db, download, { now: NOW });
    const id = idOf(db, "העברה ב-BIT");
    updateTransactions(db, [id], { paidWith: "cash" }, NOW);
    ingest(db, download, { now: NOW });
    applyPaidWith(db);
    expect(paid(db, "העברה ב-BIT")).toEqual(["cash", "user"]);
  });

  it("may change its own guess", () => {
    const db = newDb();
    ingest(db, [bank([txn({ date: "2026-03-01", amount: -4500, description: "PAYBOX" })])], { now: NOW });
    const id = idOf(db, "PAYBOX");
    db.prepare("UPDATE transactions SET paid_with = 'bit' WHERE id = ?").run(id);
    expect(applyPaidWith(db)).toBe(1);
    expect(paid(db, "PAYBOX")).toEqual(["paybox", "auto"]);
    expect(applyPaidWith(db)).toBe(0);
  });
});

describe("cash rows typed in", () => {
  it("are paid in cash, as a guess", () => {
    const db = newDb();
    const { id } = addManualTransaction(db, { date: "2026-03-05", amount: -2000, description: "קפה", categoryId: null, note: null }, NOW);
    expect(stored(db, id).paid_with).toBe("cash");
    expect(stored(db, id).paid_with_source).toBe("auto");
    expect(listTransactions(db, { paidWith: ["cash"] }).map((r) => r.id)).toEqual([id]);
  });
});

describe("updateTransactions with paidWith", () => {
  function three() {
    const db = newDb();
    ingest(
      db,
      [
        bank([
          txn({ date: "2026-03-01", amount: -100, description: "one" }),
          txn({ date: "2026-03-02", amount: -200, description: "two" }),
          txn({ date: "2026-03-03", amount: -300, description: "PAYBOX" }),
        ]),
      ],
      { now: NOW },
    );
    return { db, ids: ["one", "two", "PAYBOX"].map((d) => idOf(db, d)) };
  }

  it("sets many rows at once as the user's choice", () => {
    const { db, ids } = three();
    expect(updateTransactions(db, ids, { paidWith: "bit" }, NOW).updated).toBe(3);
    for (const d of ["one", "two", "PAYBOX"]) expect(paid(db, d)).toEqual(["bit", "user"]);
  });

  it("Not set is the user's choice: a sync does not guess again", () => {
    const { db, ids } = three();
    updateTransactions(db, ids, { paidWith: "cash" }, NOW);
    updateTransactions(db, ids, { paidWith: null }, NOW);
    for (const d of ["one", "two", "PAYBOX"]) expect(paid(db, d)).toEqual([null, "user"]);
    applyPaidWith(db);
    expect(paid(db, "PAYBOX")).toEqual([null, "user"]);
  });

  it("gives each row's value and source back, and Undo puts them back exactly", () => {
    const { db, ids } = three();
    updateTransactions(db, [ids[0] as number], { paidWith: "card" }, NOW);
    const before = ["one", "two", "PAYBOX"].map((d) => paid(db, d));
    expect(before).toEqual([["card", "user"], [null, null], ["paybox", "auto"]]);

    const done = updateTransactions(db, ids, { paidWith: "transfer" }, NOW);
    expect(done.paidWithBefore).toEqual([
      { id: ids[0], paidWith: "card", paidWithSource: "user" },
      { id: ids[1], paidWith: null, paidWithSource: null },
      { id: ids[2], paidWith: "paybox", paidWithSource: "auto" },
    ]);
    for (const s of done.paidWithBefore ?? []) {
      updateTransactions(db, [s.id], { paidWith: s.paidWith, paidWithSource: s.paidWithSource }, NOW);
    }
    expect(["one", "two", "PAYBOX"].map((d) => paid(db, d))).toEqual(before);
  });

  it("changes no amount and no account", () => {
    const { db, ids } = three();
    const rows = () => listTransactions(db).map((r) => [r.id, r.accountId, r.amount, r.flow]);
    const before = rows();
    updateTransactions(db, ids, { paidWith: "bit" }, NOW);
    expect(rows()).toEqual(before);
  });

  it("refuses a way to pay that is not on the list, and a source with nothing to go with", () => {
    const { db, ids } = three();
    expect(() => updateTransactions(db, ids, { paidWith: "bitcoin" as never }, NOW)).toThrow(CodedError);
    expect(() => updateTransactions(db, ids, { paidWithSource: "auto" }, NOW)).toThrow(CodedError);
    expect(() => updateTransactions(db, ids, { paidWith: "bit", paidWithSource: "robot" as never }, NOW)).toThrow(CodedError);
  });

  it("is listed with the row", () => {
    const { db, ids } = three();
    updateTransactions(db, [ids[0] as number], { paidWith: "bit" }, NOW);
    const row = listTransactions(db).find((r) => r.id === ids[0]);
    expect(row?.paidWith).toBe("bit");
    expect(row?.paidWithSource).toBe("user");
    expect(listTransactions(db).find((r) => r.id === ids[1])?.paidWith).toBeNull();
  });
});

describe("the Paid with filter", () => {
  it("matches any of the chosen ways, and Not set", () => {
    const db = newDb();
    ingest(
      db,
      [
        bank([
          txn({ date: "2026-03-01", amount: -100, description: "a" }),
          txn({ date: "2026-03-02", amount: -200, description: "b" }),
          txn({ date: "2026-03-03", amount: -300, description: "c" }),
          txn({ date: "2026-03-04", amount: -400, description: "d" }),
        ]),
      ],
      { now: NOW },
    );
    const [a, b, c, d] = ["a", "b", "c", "d"].map((x) => idOf(db, x)) as [number, number, number, number];
    updateTransactions(db, [a], { paidWith: "bit" }, NOW);
    updateTransactions(db, [b], { paidWith: "cash" }, NOW);
    updateTransactions(db, [c], { paidWith: "paybox" }, NOW);
    const ids = (paidWith: Parameters<typeof listTransactions>[1] extends infer F ? (F extends { paidWith?: infer P } ? P : never) : never) =>
      listTransactions(db, { paidWith }).map((r) => r.id).sort();
    expect(ids(["bit"])).toEqual([a]);
    expect(ids(["bit", "cash"])).toEqual([a, b].sort());
    expect(ids([null])).toEqual([d]);
    expect(ids([null, "paybox"])).toEqual([c, d].sort());
    expect(listTransactions(db, { paidWith: [] })).toHaveLength(4);
  });

  it("refuses a way that is not on the list", () => {
    const db = newDb();
    expect(() => listTransactions(db, { paidWith: ["bitcoin" as never] })).toThrow(CodedError);
  });
});
