import { describe, expect, it } from "vitest";
import type { BankFile, BankFileInput, BankFileRead, ImportTarget } from "@shared/types";
import { emptyTrash, listAccounts, trashTransactions, updateTransactions } from "../ledger";
import { ingest } from "../ledger/ingest";
import { quickSyncStart } from "../ledger/sync-window";
import { saveRule } from "../rules";
import { accountId, BANK_NUMBER, bank, card, categoryId, countRows, idOf, idsOf, newDb, NOW, snapshot, stored, txn } from "../testing/ledger";
import { xlsx } from "../testing/xlsx";
import type { Db } from "../db";
import { importBankFile, previewBankFile, readBankFile, undoBankImport } from "./bank-file";

const csv = (text: string, name = "statement.csv"): BankFile => ({ name, bytes: Buffer.from(text, "utf8") });

/** Windows-1255, as old bank sites write Hebrew. */
function cp1255(text: string): BankFile {
  const bytes = [...text].map((c) => {
    const code = c.charCodeAt(0);
    if (code >= 0x5d0 && code <= 0x5ea) return code - 0x5d0 + 0xe0;
    if (code === 0x20aa) return 0xa4;
    if (code > 0x7f) throw new Error(`no cp1255 byte for ${code}`);
    return code;
  });
  return { name: "STATEMENT.CSV", bytes: new Uint8Array(bytes) };
}

const table = (read: BankFileRead) => {
  if (read.kind !== "table") throw new Error("not a table");
  return read;
};

/** The import as the window asks for it: the saved choice, else the guess. */
function inputOf(db: Db, file: BankFile, account?: ImportTarget): BankFileInput {
  const read = table(readBankFile(db, file));
  const target = account ?? (read.saved && { accountId: read.saved.accountId });
  if (!target) throw new Error("no account");
  return { ...file, mapping: read.saved?.mapping ?? read.guess, account: target };
}

/** A bank account with two synced rows. */
function synced(): { db: Db; account: ImportTarget } {
  const db = newDb();
  ingest(
    db,
    [bank([txn({ date: "2026-03-05", amount: -1800, description: "Cafe Demo" }), txn({ date: "2026-03-06", amount: -25000, description: "Electric Co" })])],
    { now: NOW },
  );
  return { db, account: { accountId: accountId(db, "discount", BANK_NUMBER) } };
}

const STATEMENT = `Date,Description,Amount
05/03/2026,Cafe  Demo,-18.00
06/03/2026,Electric Co,-250.00
07/03/2026,Book Shop,-99.90
10/03/2026,Salary Demo Ltd,"9,000.00"
`;

const NEW_CARD: ImportTarget = { name: "Travel card", kind: "card", provider: "other", number: "7788" };

describe("readBankFile", () => {
  it("reads Windows-1255 Hebrew with a title above the header and a total below", () => {
    const db = newDb();
    const file = cp1255(
      `דוח תנועות בחשבון\nתאריך;תיאור;חובה;זכות\n05/03/2026;מכולת;1,234.50;\n15/03/2026;משכורת;;8,000.00\nסהכ;;1,234.50;8,000.00\n`,
    );
    const read = table(readBankFile(db, file));
    expect(read.header).toEqual(["תאריך", "תיאור", "חובה", "זכות"]);
    expect(read.sample[0]).toEqual(["05/03/2026", "מכולת", "1,234.50", ""]);
    expect(read.guess.columns).toEqual(["date", "description", "out", "in"]);
    const done = importBankFile(db, { ...file, mapping: read.guess, account: NEW_CARD }, NOW);
    expect(done).toMatchObject({ added: 2, unreadable: 0, out: 123450, in: 800000, from: "2026-03-05", to: "2026-03-15", rows: 3 });
    expect(stored(db, idOf(db, "מכולת"))).toMatchObject({ amount: -123450, source: "file", status: "completed", sync_run_id: null });
  });

  it("reads an xlsx file, with Hebrew header, date cells and a title line", () => {
    const db = newDb();
    const bytes = xlsx([
      ["פירוט עסקאות"],
      ["תאריך עסקה", "שם בית העסק", "סכום חיוב", "תאריך חיוב"],
      [{ date: 46086 }, "Cafe Demo", 18.4, { date: 46096 }],
      [{ date: 46087 }, "Market Demo", 60, { date: 46096 }],
      [{ date: 46087 }, "Shop Demo", -5, { date: 46096 }],
    ]);
    const done = importBankFile(db, inputOf(db, { name: "card.xlsx", bytes }, NEW_CARD), NOW);
    expect(done).toMatchObject({ added: 3, out: 7840, in: 500 });
    expect(stored(db, idOf(db, "Cafe Demo"))).toMatchObject({ date: "2026-03-05", processed_date: "2026-03-15", amount: -1840 });
  });

  it("sends a Splitwise export to Splitwise", () => {
    expect(readBankFile(newDb(), csv("Date,Description,Category,Cost,Currency,Dana Demo\n"))).toEqual({ kind: "splitwise" });
  });

  it("refuses other files with its own codes", () => {
    const db = newDb();
    expect(() => readBankFile(db, csv("x", "statement.xls"))).toThrow("IMPORT_FILE_TYPE");
    expect(() => readBankFile(db, csv("x", "statement.pdf"))).toThrow("IMPORT_FILE_TYPE");
    expect(() => readBankFile(db, csv("a,b,c\nd,e,f\n"))).toThrow("IMPORT_NO_HEADER");
    expect(() => readBankFile(db, csv('a,"b\n'))).toThrow("IMPORT_UNREADABLE");
    expect(() => readBankFile(db, csv("x", "a.xlsx"))).toThrow("IMPORT_UNREADABLE");
    expect(() => readBankFile(db, { name: "a.csv", bytes: new Uint8Array(10 * 1024 * 1024 + 1) })).toThrow("IMPORT_TOO_BIG");
    expect(() => readBankFile(db, csv(`Date,Description,Amount\n${"05/03/2026,x,1\n".repeat(50_001)}`))).toThrow("IMPORT_TOO_BIG");
  });

  it("tells the line numbers of rows it cannot read, and skips lines that are no transaction", () => {
    const db = synced().db;
    const file = csv(`Title
Date,Description,Amount

05/03/2026,Fine,-1
31/02/2026,No such day,-2
06/03/2026,No amount,
Total,,-3
`);
    const preview = previewBankFile(db, inputOf(db, file, NEW_CARD));
    expect(preview).toMatchObject({ added: 1, unreadable: 2, unreadableRows: [5, 6] });
  });
});

describe("previewBankFile", () => {
  it("counts what would happen and saves nothing, not even a new account", () => {
    const { db, account } = synced();
    const before = snapshot(db);
    expect(previewBankFile(db, inputOf(db, csv(STATEMENT), account))).toEqual({
      added: 2,
      completed: 0,
      already: 2,
      unreadable: 0,
      unreadableRows: [],
      from: "2026-03-05",
      to: "2026-03-10",
      out: 9990,
      in: 900000,
    });
    previewBankFile(db, inputOf(db, csv(STATEMENT), NEW_CARD));
    expect(snapshot(db)).toEqual(before);
    expect(listAccounts(db)).toHaveLength(1);
    expect(readBankFile(db, csv(STATEMENT))).toMatchObject({ saved: null });
  });

  it("refuses a choice that does not add up", () => {
    const { db, account } = synced();
    const input = inputOf(db, csv(STATEMENT), account);
    const columns = (c: BankFileInput["mapping"]["columns"]) => ({ ...input, mapping: { ...input.mapping, columns: c } });
    expect(() => previewBankFile(db, columns(["date", "description", "skip"]))).toThrow("BAD_REQUEST");
    expect(() => previewBankFile(db, columns(["date", "date", "amount"]))).toThrow("BAD_REQUEST");
    expect(() => previewBankFile(db, columns(["date", "description"]))).toThrow("BAD_REQUEST");
    for (const account of [{ accountId: 999 }, { ...NEW_CARD, number: "12" }, { ...NEW_CARD, name: " " }, { ...NEW_CARD, provider: "discount" as const }]) {
      expect(() => previewBankFile(db, { ...input, account })).toThrow("BAD_REQUEST");
    }
  });
});

describe("importBankFile", () => {
  it("adds only what the synced account does not have, and nothing the second time", () => {
    const { db, account } = synced();
    const first = importBankFile(db, inputOf(db, csv(STATEMENT), account), NOW);
    expect(first).toMatchObject({ added: 2, already: 2 });
    expect(countRows(db)).toBe(4);
    const second = importBankFile(db, inputOf(db, csv(STATEMENT), account), NOW);
    expect(second).toMatchObject({ added: 0, already: 4 });
    expect(countRows(db)).toBe(4);
  });

  it("keeps two identical purchases of one day, also beside a synced one", () => {
    const { db, account } = synced();
    const file = csv("Date,Description,Amount\n05/03/2026,Cafe Demo,-18\n05/03/2026,Cafe Demo,-18\n05/03/2026,Cafe Demo,-18\n");
    expect(importBankFile(db, inputOf(db, file, account), NOW)).toMatchObject({ added: 2, already: 1 });
    expect(idsOf(db, "Cafe Demo")).toHaveLength(3);
    expect(importBankFile(db, inputOf(db, file, account), NOW)).toMatchObject({ added: 0, already: 3 });
  });

  it("does not bring back a row the user put in Trash, or emptied from it", () => {
    const { db, account } = synced();
    importBankFile(db, inputOf(db, csv(STATEMENT), account), NOW);
    trashTransactions(db, [idOf(db, "Book Shop")]);
    expect(importBankFile(db, inputOf(db, csv(STATEMENT), account), NOW)).toMatchObject({ added: 0 });
    emptyTrash(db);
    expect(importBankFile(db, inputOf(db, csv(STATEMENT), account), NOW)).toMatchObject({ added: 0 });
    expect(countRows(db)).toBe(3);
  });

  it("runs the rules and card bills, as a sync does", () => {
    const db = newDb();
    ingest(db, [card("4321", [txn({ date: "2026-02-10", amount: -10000, description: "Shop", processedDate: "2026-03-10" })])], { now: NOW });
    const food = categoryId(db, "Food");
    saveRule(db, {
      id: null,
      rule: { name: "books", enabled: true, join: "all", conditions: [{ kind: "text", field: "description", mode: "contains", values: ["book"] }], setCategoryId: food, setExcluded: null },
    });
    const file = csv("Date,Description,Amount\n07/03/2026,Book Shop,-99.90\n10/03/2026,CAL 4321,-100\n");
    importBankFile(db, inputOf(db, file, { name: "Main", kind: "bank", provider: "other", number: "555-1234" }), NOW);
    expect(stored(db, idOf(db, "Book Shop"))).toMatchObject({ category_id: food, category_source: "rule" });
    expect(stored(db, idOf(db, "CAL 4321"))).toMatchObject({ internal: 1 });
  });

  it("makes the new account, and its number finds it again", () => {
    const db = newDb();
    importBankFile(db, inputOf(db, csv(STATEMENT), NEW_CARD), NOW);
    const hapoalim: ImportTarget = { name: "Joint", kind: "bank", provider: "hapoalim", number: "12-345-678901" };
    const one = importBankFile(db, inputOf(db, csv(STATEMENT), hapoalim), NOW);
    const again = importBankFile(db, inputOf(db, csv(STATEMENT), hapoalim), NOW);
    expect(again).toMatchObject({ accountId: one.accountId, added: 0 });
    expect(listAccounts(db)).toMatchObject([
      { provider: "hapoalim", kind: "bank", name: "Joint", accountNumber: "12-345-678901", syncEnabled: true, lastSyncedAt: null },
      { provider: "other", kind: "card", name: "Travel card", cardMode: "credit", lastSyncedAt: null },
    ]);
    // No sync happened: the next one is a full one.
    expect(quickSyncStart(db, "hapoalim", "2026-03-31")).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM sync_runs").get()).toEqual({ n: 0 });
  });

  it("completes a pending row the file has settled, and leaves a later one alone", () => {
    const db = newDb();
    const pending = (date: string, amount: number) => txn({ date, amount, description: "Fuel", status: "pending" });
    ingest(db, [bank([pending("2026-03-04", -10000), pending("2026-03-20", -10100)])], { now: NOW });
    const file = csv("Date,Description,Amount\n05/03/2026,Fuel,-103.00\n06/03/2026,Other,-1\n");
    const account = { accountId: accountId(db, "discount", BANK_NUMBER) };
    expect(importBankFile(db, inputOf(db, file, account), NOW)).toMatchObject({ added: 1, completed: 1, out: 100 });
    const [first, later] = idsOf(db, "Fuel");
    expect(stored(db, first as number)).toMatchObject({ status: "completed", amount: -10300, date: "2026-03-05" });
    expect(stored(db, later as number)).toMatchObject({ status: "pending", amount: -10100, gone_at: null });
  });
});

describe("review fixes", () => {
  it("completes a pending row the file has with the same day, amount and text", () => {
    const db = newDb();
    ingest(db, [bank([txn({ date: "2026-03-05", amount: -1800, description: "Cafe Demo", status: "pending" })])], { now: NOW });
    const account = { accountId: accountId(db, "discount", BANK_NUMBER) };
    const file = csv("Date,Description,Amount\n05/03/2026,Cafe Demo,-18\n");
    expect(importBankFile(db, inputOf(db, file, account), NOW)).toMatchObject({ added: 0, completed: 1, already: 0 });
    expect(countRows(db)).toBe(1);
    expect(stored(db, idOf(db, "Cafe Demo"))).toMatchObject({ status: "completed" });
  });

  it("a later sync takes over the file's account when the file had only the last digits", () => {
    const db = newDb();
    const file = csv("Date,Description,Amount\n05/03/2026,Cafe Demo,-18\n");
    const target: ImportTarget = { name: "Main", kind: "bank", provider: "discount", number: "0300" };
    const { accountId: fileAccount } = importBankFile(db, inputOf(db, file, target), NOW);
    const result = ingest(db, [bank([txn({ date: "2026-03-05", amount: -1800, description: "Cafe Demo" })])], { now: NOW });
    expect(result.newRows).toBe(0);
    expect(accountId(db, "discount", BANK_NUMBER)).toBe(fileAccount);
    expect(listAccounts(db)).toHaveLength(1);
  });

  it("a file whose number is the end of a synced account's goes into that account", () => {
    const { db } = synced();
    const target: ImportTarget = { name: "Main", kind: "bank", provider: "discount", number: "200300" };
    const result = importBankFile(db, inputOf(db, csv(STATEMENT), target), NOW);
    expect(result.accountId).toBe(accountId(db, "discount", BANK_NUMBER));
    expect(result).toMatchObject({ added: 2, already: 2 });
  });
});

describe("a sync after an import", () => {
  it("adds nothing twice, and takes over the file's rows with the bank's facts", () => {
    const db = newDb();
    const file = csv("Date,Description,Amount\n05/03/2026,Cafe Demo,18\n06/03/2026,Sofa Store,250\n");
    const target: ImportTarget = { name: "Card", kind: "card", provider: "visaCal", number: "4321" };
    importBankFile(db, inputOf(db, file, target), NOW);
    const result = ingest(
      db,
      [
        card("4321", [
          txn({ date: "2026-03-05", amount: -1800, description: "Cafe Demo", processedDate: "2026-04-02", identifier: "a1" }),
          // The bank knows it is a payment of three; the file did not.
          txn({ date: "2026-03-06", amount: -25000, description: "Sofa Store", processedDate: "2026-04-02", installment: { number: 1, total: 3 } }),
        ]),
      ],
      { now: NOW },
    );
    expect(result.newRows).toBe(0);
    expect(countRows(db)).toBe(2);
    expect(stored(db, idOf(db, "Cafe Demo"))).toMatchObject({ source: "sync", processed_date: "2026-04-02", identifier: "a1" });
    expect(stored(db, idOf(db, "Sofa Store"))).toMatchObject({ source: "sync", installment_number: 1, installment_total: 3 });
  });
});

describe("saved layouts", () => {
  it("a second file with the same header goes to the preview with the same choice", () => {
    const { db, account } = synced();
    expect(table(readBankFile(db, csv(STATEMENT))).saved).toBeNull();
    const input = inputOf(db, csv(STATEMENT), account);
    importBankFile(db, { ...input, mapping: { ...input.mapping, dateOrder: "mdy" } }, NOW);
    const next = csv("April\nDate,Description,Amount\n01/04/2026,Cafe Demo,-18\n", "april.csv");
    const read = table(readBankFile(db, next));
    expect(read.saved).toEqual({ accountId: (account as { accountId: number }).accountId, mapping: { ...input.mapping, dateOrder: "mdy" } });
    expect(table(readBankFile(db, csv("Date,Details,Amount\n01/04/2026,x,1\n"))).saved).toBeNull();
  });
});

describe("undoBankImport", () => {
  it("takes out what was added, puts back what was completed, and forgets the layout and a new account", () => {
    const db = newDb();
    ingest(db, [bank([txn({ date: "2026-03-05", amount: -10000, description: "Fuel", status: "pending" })])], { now: NOW });
    const before = snapshot(db);
    const account = { accountId: accountId(db, "discount", BANK_NUMBER) };
    const file = csv("Date,Description,Amount\n05/03/2026,Fuel,-103\n06/03/2026,Other,-1\n");
    const done = importBankFile(db, inputOf(db, file, account), NOW);
    expect(undoBankImport(db, done.undoId, NOW)).toEqual({ removed: 1 });
    expect(snapshot(db)).toEqual(before);
    expect(table(readBankFile(db, file)).saved).toBeNull();
    expect(() => undoBankImport(db, done.undoId, NOW)).toThrow("BAD_REQUEST");

    const other = importBankFile(db, inputOf(db, csv(STATEMENT), NEW_CARD), NOW);
    updateTransactions(db, [idOf(db, "Book Shop")], { note: "mine" });
    undoBankImport(db, other.undoId, NOW);
    expect(snapshot(db)).toEqual(before);
    expect(listAccounts(db)).toHaveLength(1);
  });

  it("leaves a row a sync has brought since", () => {
    const { db, account } = synced();
    const done = importBankFile(db, inputOf(db, csv(STATEMENT), account), NOW);
    ingest(db, [bank([txn({ date: "2026-03-07", amount: -9990, description: "Book Shop" })])], { now: NOW });
    expect(undoBankImport(db, done.undoId, NOW)).toEqual({ removed: 1 });
    expect(idsOf(db, "Book Shop")).toHaveLength(1);
  });
});
