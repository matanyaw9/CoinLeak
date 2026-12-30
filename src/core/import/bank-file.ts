// Importing a bank's or card's own CSV or Excel file (spec 72): reading it into
// rows, previewing what it would add, saving those rows through the same path
// as a sync, and undoing that.

import { CodedError } from "@shared/errors";
import { isProviderId, providerKind } from "@shared/providers";
import type {
  BankFile,
  BankFileImported,
  BankFileInput,
  BankFilePreview,
  BankFileRead,
  ColumnMapping,
  ColumnRole,
  ImportTarget,
  ScrapedTransaction,
} from "@shared/types";
import { transaction, type Db } from "../db";
import { applyAutomatic, ingestFile, numberDigits, planFile, type FilePlan } from "../ledger/ingest";
import { normalizeDescription } from "../ledger/dedup";
import { check, isId } from "../ledger/validate";
import { cellText, parseDateCell, parseMoneyCell } from "./cells";
import { readCsv } from "./csv";
import { findHeader, forgetLayout, guessMapping, layoutHash, savedLayout, saveLayout, type SavedLayout } from "./layouts";
import { readXlsx, ROWS_MAX } from "./xlsx";

export const BANK_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const ACCOUNT_NAME_MAX = 60;
export const ACCOUNT_NUMBER_MAX = 40;
/** Longer is no description; a synced one is far shorter. */
const DESCRIPTION_CUT = 500;
/** Rows shown while matching the columns. */
const SAMPLE_ROWS = 10;
/** Line numbers of unreadable rows the preview lists. */
const UNREADABLE_LISTED = 20;
const NO_DESCRIPTION = "No description";

const ROLES: ReadonlySet<string> = new Set<ColumnRole>(["date", "description", "amount", "out", "in", "charged", "skip"]);

// ---- Reading the file ----

interface Table {
  /** One per column; empty for a column with no name. */
  header: string[];
  /** The rows under the header that hold anything, each with its line number in the file. */
  data: { line: number; cells: string[] }[];
}

/** Every row of the file as text, empty rows kept, so a row's place is its line number. */
function readRows(file: BankFile): { rows: string[][]; csv: boolean } {
  check(typeof file === "object" && file !== null && typeof file.name === "string" && file.bytes instanceof Uint8Array);
  if (file.bytes.byteLength > BANK_FILE_MAX_BYTES) throw new CodedError("IMPORT_TOO_BIG");
  const bytes = Buffer.from(file.bytes.buffer, file.bytes.byteOffset, file.bytes.byteLength);
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) {
    try {
      return { rows: readXlsx(bytes), csv: false };
    } catch (e) {
      // A broken zip or number anywhere in it: our own code says so.
      throw e instanceof CodedError ? e : new CodedError("IMPORT_UNREADABLE");
    }
  }
  if (name.endsWith(".csv")) return { rows: csvRows(decode(bytes)), csv: true };
  throw new CodedError("IMPORT_FILE_TYPE");
}

/** UTF-8, or else Windows-1255, which Israeli bank sites still write. */
function decode(bytes: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1255").decode(bytes);
  }
}

/** The file read with the delimiter that makes the most rows of one width. */
function csvRows(text: string): string[][] {
  let best: { rows: string[][]; same: number; width: number } | null = null;
  // A broken quote can still pass with another delimiter, as one long column.
  let broken = false;
  for (const delimiter of [",", ";", "\t"]) {
    const rows = readCsv(text, delimiter, true);
    if (!rows) {
      broken = true;
      continue;
    }
    const widths = new Map<number, number>();
    for (const r of rows.slice(0, 100)) if (r.length >= 3) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);
    const [width, same] = [...widths].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0, 0];
    if (!best || same > best.same || (same === best.same && width > best.width)) best = { rows, same, width };
  }
  if (!best || (broken && best.same === 0)) throw new CodedError("IMPORT_UNREADABLE");
  return best.rows;
}

function tableOf(rows: string[][]): Table {
  const at = findHeader(rows);
  if (at === null) throw new CodedError("IMPORT_NO_HEADER");
  const data = rows
    .slice(at + 1)
    .map((cells, i) => ({ line: at + 2 + i, cells }))
    .filter((r) => r.cells.some((c) => cellText(c) !== ""));
  if (data.length > ROWS_MAX) throw new CodedError("IMPORT_TOO_BIG");
  const header = (rows[at] as string[]).map(cellText);
  while (header.at(-1) === "") header.pop();
  // A column with values and no name still gets a picker.
  const width = data.slice(0, SAMPLE_ROWS).reduce((w, r) => Math.max(w, r.cells.findLastIndex((c) => cellText(c) !== "") + 1), header.length);
  while (header.length < width) header.push("");
  return { header, data };
}

/** The layout is the header's names: a column with no name does not change it. */
function hashOf(table: Table): string {
  const names = [...table.header];
  while (names.at(-1) === "") names.pop();
  return layoutHash(names);
}

const isSplitwise = (header: string[] | undefined): boolean =>
  header !== undefined && header.length > 5 && header.slice(0, 5).join(",") === "Date,Description,Category,Cost,Currency";

/** What the import screen shows first. Saves nothing. */
export function readBankFile(db: Db, file: BankFile): BankFileRead {
  const { rows, csv } = readRows(file);
  if (csv && isSplitwise(rows[0])) return { kind: "splitwise" };
  const table = tableOf(rows);
  const data = table.data.map((r) => r.cells);
  const guess = guessMapping(table.header, data);
  const saved = savedLayout(db, hashOf(table));
  return {
    kind: "table",
    header: table.header,
    sample: data.slice(0, SAMPLE_ROWS).map((r) => table.header.map((_, i) => cellText(r[i] ?? ""))),
    guess,
    saved: saved && { ...saved, mapping: fit(saved.mapping, table.header.length) },
  };
}

/** A saved choice over a file that has a column more or less with no name. */
function fit(mapping: ColumnMapping, width: number): ColumnMapping {
  return { ...mapping, columns: Array.from({ length: width }, (_, i) => mapping.columns[i] ?? "skip") };
}

// ---- Rows ----

interface Parsed {
  rows: ScrapedTransaction[];
  /** Line numbers of rows that look like transactions and could not be read. */
  unreadable: number[];
}

/**
 * A line whose date cell has no digit is a title, a second header or a total,
 * not a transaction. One with a date or an amount that does not read is told.
 */
function parseRows(table: Table, mapping: ColumnMapping): Parsed {
  const at = (role: ColumnRole) => mapping.columns.indexOf(role);
  const [date, description, amount, out, into, charged] = (["date", "description", "amount", "out", "in", "charged"] as const).map(at);
  const rows: ScrapedTransaction[] = [];
  const unreadable: number[] = [];
  for (const { line, cells } of table.data) {
    const cell = (i: number | undefined) => cells[i ?? -1] ?? "";
    if (!/\d/.test(cell(date))) continue;
    const day = parseDateCell(cell(date), mapping.dateOrder);
    const money = amount === -1 ? pairOf(cell(out), cell(into)) : signedOf(cell(amount), mapping.outSign);
    if (day === null || money === null) {
      unreadable.push(line);
      continue;
    }
    rows.push({
      date: day,
      processedDate: parseDateCell(cell(charged), mapping.dateOrder),
      amount: money,
      originalAmount: null,
      originalCurrency: null,
      description: normalizeDescription(cellText(cell(description))).slice(0, DESCRIPTION_CUT) || NO_DESCRIPTION,
      memo: null,
      status: "completed",
      installment: null,
      identifier: null,
    });
  }
  return { rows, unreadable };
}

function signedOf(cell: string, outSign: ColumnMapping["outSign"]): number | null {
  const value = parseMoneyCell(cell);
  if (value === null) return null;
  return outSign === "negative" || value === 0 ? value : -value;
}

/** Money in less money out, whichever sign the file gives them. Null when both cells are empty or one does not read. */
function pairOf(outCell: string, inCell: string): number | null {
  const read = (cell: string): number | null => (/\d/.test(cell) ? parseMoneyCell(cell) : 0);
  const out = read(outCell);
  const into = read(inCell);
  if (out === null || into === null || (!/\d/.test(outCell) && !/\d/.test(inCell))) return null;
  return Math.abs(into) - Math.abs(out);
}

// ---- What an import would do ----

interface Request {
  table: Table;
  mapping: ColumnMapping;
  parsed: Parsed;
  target: ImportTarget;
}

function requestOf(input: BankFileInput): Request {
  const table = tableOf(readRows(input).rows);
  const mapping = checkMapping(input.mapping, table.header.length);
  check(typeof input.account === "object" && input.account !== null);
  return { table, mapping, parsed: parseRows(table, mapping), target: input.account };
}

function checkMapping(mapping: ColumnMapping, width: number): ColumnMapping {
  check(typeof mapping === "object" && mapping !== null && Array.isArray(mapping.columns));
  const { columns, outSign, dateOrder } = mapping;
  check(columns.length === width && columns.every((c) => ROLES.has(c)));
  check((outSign === "negative" || outSign === "positive") && (dateOrder === "dmy" || dateOrder === "mdy"));
  const count = (role: ColumnRole) => columns.filter((c) => c === role).length;
  check([...ROLES].every((role) => role === "skip" || count(role as ColumnRole) <= 1));
  // One signed amount, or money out and money in.
  check(count("date") === 1 && count("description") === 1);
  check(count("amount") === 1 ? count("out") + count("in") === 0 : count("out") + count("in") > 0);
  return { columns: [...columns], outSign, dateOrder };
}

/**
 * The account of the target, made if it is new. A provider and number already
 * here are that account. Only a bank account or a card takes a file.
 */
/**
 * The account a typed number means: the exact one, or for a real bank the one
 * synced account whose number ends with the typed digits ("678901" is
 * "12-345-678901"), so a file and a sync of one account meet.
 */
function sameAccount(db: Db, provider: string, typed: string): { id: number; kind: string } | undefined {
  const exact = db.prepare("SELECT id, kind FROM accounts WHERE provider = ? AND account_number = ?").get(provider, typed) as
    | { id: number; kind: string }
    | undefined;
  if (exact || provider === "other") return exact;
  const digits = numberDigits(typed);
  const fits = (
    db.prepare("SELECT id, kind, account_number FROM accounts WHERE provider = ?").all(provider) as {
      id: number;
      kind: string;
      account_number: string;
    }[]
  ).filter((r) => numberDigits(r.account_number).endsWith(digits));
  return fits.length === 1 ? fits[0] : undefined;
}

function accountOf(db: Db, target: ImportTarget, at: string): { id: number; made: boolean } {
  if ("accountId" in target) {
    check(isId(target.accountId));
    check(db.prepare("SELECT 1 FROM accounts WHERE id = ? AND kind IN ('bank', 'card')").get(target.accountId) !== undefined);
    return { id: target.accountId, made: false };
  }
  const { name, kind, provider, number } = target;
  check(typeof name === "string" && typeof number === "string" && (kind === "bank" || kind === "card"));
  check(provider === "other" || (isProviderId(provider) && providerKind(provider) === kind));
  const [title, digits] = [name.trim(), number.trim()];
  check(title.length > 0 && title.length <= ACCOUNT_NAME_MAX);
  check(digits.replace(/\D/g, "").length >= 4 && digits.length <= ACCOUNT_NUMBER_MAX);
  const known = sameAccount(db, provider, digits);
  if (known) {
    check(known.kind === kind);
    return { id: known.id, made: false };
  }
  // An "other" bank is stored like any account: no provider list shows it, and no sync asks for it.
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO accounts (provider, kind, account_number, name, card_mode, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(provider, kind, digits, title, kind === "card" ? "credit" : null, at);
  return { id: Number(lastInsertRowid), made: true };
}

function countsOf({ rows, unreadable }: Parsed, plan: FilePlan): BankFilePreview {
  const settled = new Set(plan.settle.values());
  const added = plan.fresh.filter((_, i) => !settled.has(i)).map((r) => r.t.amount);
  const days = rows.map((r) => r.date).sort();
  return {
    added: added.length,
    completed: plan.settle.size,
    already: plan.already,
    unreadable: unreadable.length,
    unreadableRows: unreadable.slice(0, UNREADABLE_LISTED),
    from: days[0] ?? null,
    to: days.at(-1) ?? null,
    out: added.reduce((sum, n) => sum - Math.min(n, 0), 0),
    in: added.reduce((sum, n) => sum + Math.max(n, 0), 0),
  };
}

/** Undone at the end, so a preview of a new account saves nothing. */
export function previewBankFile(db: Db, input: BankFileInput): BankFilePreview {
  const { parsed, target } = requestOf(input);
  db.exec("BEGIN IMMEDIATE");
  try {
    const account = accountOf(db, target, new Date(0).toISOString());
    return countsOf(parsed, planFile(db, account.id, parsed.rows));
  } finally {
    db.exec("ROLLBACK");
  }
}

// ---- Importing and Undo ----

interface UndoRecord {
  accountId: number;
  madeAccount: boolean;
  added: number[];
  /** The pending rows the file completed, as they were. */
  settled: Record<string, unknown>[];
  layout: { hash: string; before: SavedLayout | null };
}

/** Kept while the database is open: Undo is for the toast's few seconds. */
const undoable = new WeakMap<Db, Map<number, UndoRecord>>();
let lastUndoId = 0;

export interface BankImport extends BankFileImported {
  /** For the log only: how many rows the file had, and which layout. */
  rows: number;
  layout: string;
}

export function importBankFile(db: Db, input: BankFileInput, now = new Date()): BankImport {
  const { table, mapping, parsed, target } = requestOf(input);
  const at = now.toISOString();
  const hash = hashOf(table);
  return transaction(db, () => {
    const account = accountOf(db, target, at);
    const pending = db
      .prepare("SELECT * FROM transactions WHERE account_id = ? AND status = 'pending' ORDER BY id")
      .all(account.id) as Record<string, unknown>[];
    const done = ingestFile(db, account.id, parsed.rows, now);
    const before = savedLayout(db, hash);
    saveLayout(db, hash, { mapping, accountId: account.id }, at);

    const records = undoable.get(db) ?? new Map<number, UndoRecord>();
    undoable.set(db, records);
    const undoId = ++lastUndoId;
    records.set(undoId, {
      accountId: account.id,
      madeAccount: account.made,
      added: done.added,
      settled: pending.filter((r) => done.settle.has(r["id"] as number)),
      layout: { hash, before },
    });
    return { ...countsOf(parsed, done), accountId: account.id, undoId, rows: table.data.length, layout: hash.slice(0, 8) };
  });
}

/** The columns a completing row changes (spec 04), to put back. */
const SETTLED_COLUMNS = [
  "amount",
  "date",
  "processed_date",
  "original_amount",
  "original_currency",
  "status",
  "identifier",
  "dedup_hash",
  "dedup_seq",
  "source",
  "gone_at",
  "gone_counted",
  "updated_at",
] as const;

/**
 * Takes out the rows that import added and puts back what it completed. A row a
 * sync has brought since is the bank's and stays.
 */
export function undoBankImport(db: Db, undoId: number, now = new Date()): { removed: number } {
  const record = undoable.get(db)?.get(undoId);
  check(record !== undefined);
  const removed = transaction(db, () => {
    // A bank line that pays one of these rows lets go of it, then bills rematch.
    const unlink = db.prepare("UPDATE transactions SET card_bill_txn_id = NULL WHERE card_bill_txn_id = ?");
    const remove = db.prepare("DELETE FROM transactions WHERE id = ? AND source = 'file'");
    const isFile = db.prepare("SELECT 1 FROM transactions WHERE id = ? AND source = 'file'");
    let count = 0;
    for (const id of record.added) {
      if (isFile.get(id) === undefined) continue;
      unlink.run(id);
      count += Number(remove.run(id).changes);
    }
    const restore = db.prepare(
      `UPDATE transactions SET ${SETTLED_COLUMNS.map((c) => `${c} = ?`).join(", ")} WHERE id = ? AND source = 'file'`,
    );
    for (const row of record.settled) restore.run(...SETTLED_COLUMNS.map((c) => row[c] as string | number | null), row["id"] as number);

    const { hash, before } = record.layout;
    if (before) saveLayout(db, hash, before, now.toISOString());
    else forgetLayout(db, hash);
    // The account made for this file goes too, unless something uses it by now.
    if (record.madeAccount) {
      db.prepare(
        `DELETE FROM accounts WHERE id = ?1
           AND id NOT IN (SELECT account_id FROM transactions WHERE account_id = ?1)
           AND id NOT IN (SELECT account_id FROM trash_tombstones WHERE account_id = ?1)
           AND id NOT IN (SELECT account_id FROM rule_conditions WHERE account_id IS NOT NULL)`,
      ).run(record.accountId);
    }
    applyAutomatic(db, now);
    return count;
  });
  undoable.get(db)?.delete(undoId);
  return { removed };
}
