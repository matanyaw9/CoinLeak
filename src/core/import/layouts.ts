// How a bank file's columns are laid out (spec 72): which row is the header, a
// first guess at what each column holds, and the choice the user made, saved
// per header row in `file_layouts`.

import { createHash } from "node:crypto";
import type { ColumnMapping, ColumnRole, DateOrder } from "@shared/types";
import type { Db } from "../db";
import { cellText, certainDateOrder, parseDateCell, parseMoneyCell } from "./cells";

/** Title lines above the header are fewer than this. */
const HEADER_SEARCH = 30;
/** A header needs at least this many words. */
const HEADER_WORDS = 3;

const isDate = (cell: string): boolean => parseDateCell(cell, "dmy") !== null || parseDateCell(cell, "mdy") !== null;
const isNumber = (cell: string): boolean => parseMoneyCell(cell) !== null;
const isWords = (cell: string): boolean => cellText(cell) !== "" && !isDate(cell) && !isNumber(cell);

/**
 * The first of the top rows with at least three words, followed by rows with a
 * date and a number. A row whose words name a date, a description and an amount
 * wins over an earlier one that does not: a bank's summary box above the table
 * can look like a header too. Null when there is none.
 */
export function findHeader(rows: string[][]): number | null {
  let first: number | null = null;
  for (let at = 0; at < Math.min(rows.length, HEADER_SEARCH); at++) {
    const header = rows[at] as string[];
    if (header.filter(isWords).length < HEADER_WORDS) continue;
    const next = rows.slice(at + 1, at + 20).filter((r) => r.some((c) => cellText(c) !== ""));
    if (!next.slice(0, 3).some((r) => r.some(isDate) && r.some((c) => !isDate(c) && isNumber(c)))) continue;
    if (namesColumns(header)) return at;
    first ??= at;
  }
  return first;
}

// What header cells say, Hebrew and English. Earlier patterns are surer.
const WORDS = {
  charged: [/תאריך.*(חיוב|ערך)|(חיוב|ערך).*תאריך|value date|charged? date|date of charge|billing date|posting date|posted/i],
  date: [/תאריך.*(עסקה|רכישה|ביצוע)/i, /תאריך|\bdate\b/i],
  description: [/בית.*עסק|תיאור|תאור|description|merchant|payee/i, /פרטים|פעולה|details|narrative|transaction/i],
  out: [/חובה|debit|money out|paid out|withdrawal/i],
  in: [/זכות|money in|paid in|deposit|credit(?!\s*card)/i],
  amount: [/סכום.*ה?חיוב|billed amount|charge amount/i, /סכום|amount|\bsum\b/i, /חובה.*זכות|זכות.*חובה/i],
} as const;

/** A running balance, never an amount. */
const BALANCE = /יתרה|balance/i;

/** The first column a pattern names, among those not taken; -1 for none. */
function named(header: string[], role: keyof typeof WORDS, taken: Set<number>): number {
  for (const pattern of WORDS[role]) {
    const at = header.findIndex((cell, i) => {
      const text = cellText(cell);
      if (taken.has(i) || BALANCE.test(text) || !pattern.test(text)) return false;
      // "חובה/זכות" is one signed column, not the money out or the money in one.
      return !((role === "out" || role === "in") && WORDS.amount[2].test(text));
    });
    if (at !== -1) return at;
  }
  return -1;
}

function namesColumns(header: string[]): boolean {
  const none = new Set<number>();
  const has = (role: keyof typeof WORDS) => named(header, role, none) !== -1;
  return has("date") && has("description") && (has("amount") || has("out") || has("in"));
}

/** A first choice for every column, from the header's words and then the values under it. */
export function guessMapping(header: string[], data: string[][]): ColumnMapping {
  const columns: ColumnRole[] = header.map(() => "skip");
  const taken = new Set<number>();
  const take = (at: number, role: ColumnRole): boolean => {
    if (at === -1) return false;
    columns[at] = role;
    taken.add(at);
    return true;
  };
  const sample = data.slice(0, 200);
  const values = (at: number): string[] => sample.map((r) => cellText(r[at] ?? "")).filter((c) => c !== "");
  /** The free column that scores highest on its values; -1 when none scores above zero. */
  const best = (score: (cells: string[]) => number): number => {
    let found = -1;
    let top = 0;
    for (let i = 0; i < header.length; i++) {
      if (taken.has(i) || BALANCE.test(header[i] ?? "")) continue;
      const points = score(values(i));
      if (points > top) [found, top] = [i, points];
    }
    return found;
  };

  take(named(header, "charged", taken), "charged");
  if (!take(named(header, "date", taken), "date") && !take(best((c) => c.filter(isDate).length), "date")) {
    // Only a charge date: that is the day then.
    const charged = columns.indexOf("charged");
    if (charged !== -1) columns[charged] = "date";
  }
  take(named(header, "description", taken), "description");
  const out = take(named(header, "out", taken), "out");
  const into = take(named(header, "in", taken), "in");
  // One of the pair alone does not take the place of a column that says "amount".
  const amount = named(header, "amount", taken);
  if (!(out && into) && amount !== -1) {
    columns.forEach((role, i) => {
      if (role === "out" || role === "in") {
        columns[i] = "skip";
        taken.delete(i);
      }
    });
    take(amount, "amount");
  } else if (!out && !into) {
    // Money has decimals more often than a reference number does.
    take(best((c) => c.filter((v) => isNumber(v) && !isDate(v)).length + c.filter((v) => /\.\d{2}\b/.test(v)).length), "amount");
  }
  if (!columns.includes("description")) {
    take(best((c) => c.filter(isWords).join("").length), "description");
  }

  const amounts = columns.indexOf("amount");
  const signs = amounts === -1 ? [] : data.map((r) => parseMoneyCell(r[amounts] ?? "") ?? 0);
  // A card's file writes its purchases above zero; a bank's writes money out below it.
  const outSign = signs.filter((n) => n > 0).length > signs.filter((n) => n < 0).length ? "positive" : "negative";
  return { columns, outSign, dateOrder: guessDateOrder(columns, data) };
}

function guessDateOrder(columns: ColumnRole[], data: string[][]): DateOrder {
  const at = columns.indexOf("date");
  for (const row of data) {
    const order = certainDateOrder(row[at] ?? "");
    if (order) return order;
  }
  return "dmy";
}

// ---- Saved choices ----

/** The same header row gives the same hash, whatever the rows under it. */
export function layoutHash(header: string[]): string {
  return createHash("sha256").update(JSON.stringify(header.map(cellText))).digest("hex");
}

export interface SavedLayout {
  mapping: ColumnMapping;
  accountId: number;
}

export function savedLayout(db: Db, hash: string): SavedLayout | null {
  const row = db.prepare("SELECT mapping, account_id FROM file_layouts WHERE hash = ?").get(hash) as
    | { mapping: string; account_id: number }
    | undefined;
  return row ? { mapping: JSON.parse(row.mapping) as ColumnMapping, accountId: row.account_id } : null;
}

export function saveLayout(db: Db, hash: string, { mapping, accountId }: SavedLayout, at: string): void {
  const { columns, outSign, dateOrder } = mapping;
  db.prepare(
    `INSERT INTO file_layouts (hash, mapping, account_id, saved_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (hash) DO UPDATE SET mapping = excluded.mapping, account_id = excluded.account_id, saved_at = excluded.saved_at`,
  ).run(hash, JSON.stringify({ columns, outSign, dateOrder }), accountId, at);
}

export function forgetLayout(db: Db, hash: string): void {
  db.prepare("DELETE FROM file_layouts WHERE hash = ?").run(hash);
}
