// Shared expenses in the ledger (spec 65): one 'shared' account per Splitwise
// group, one row per expense the user is part of. An export is always the
// whole group, so importing again compares it with the rows already here.

import { createHash } from "node:crypto";
import type {
  Agorot,
  IsoDate,
  SharedFile,
  SharedGroup,
  SharedImportCounts,
  SharedImportInput,
} from "@shared/types";
import { CodedError } from "@shared/errors";
import { DESCRIPTION_MAX } from "@shared/limits";
import { transaction, type Db } from "../db";
import { isIsoDate } from "../ledger/dates";
import { normalizeDescription, SequenceCounter } from "../ledger/dedup";
import { setSharedCategories } from "../ledger/shared-categories";
import { check, isId } from "../ledger/validate";
import { applyRulesInTransaction } from "../rules/engine";
import { readSplitwise, type SharedExpense } from "./splitwise";

/** Real exports are far below this; a bigger file is a mistake. */
export const SHARED_FILE_MAX = 5_000_000;
export const GROUP_NAME_MAX = 60;
/** What a settle-up is called here: Splitwise's own text names people. */
export const SETTLE_UP = "Settle-up";
const SHEKEL = "ILS";
/** A rate is kept in ten-thousandths. */
const RATE_ONE = 10_000;
/** 1,000 shekels for one unit; anything above is a typing mistake. */
const RATE_MAX = 1_000 * RATE_ONE;

// ---- Reading a file, before anything is saved ----

/** What the import dialog asks about. */
export function readSharedFile(db: Db, text: string): SharedFile {
  const file = parse(text);
  const all = file.people.flatMap((p) => file.expensesOf(p));
  const names = new Set(all.filter((e) => e.kind === "expense").map((e) => e.category));
  const chosen = new Map(
    (db.prepare("SELECT name, category_id FROM shared_categories").all() as { name: string; category_id: number | null }[]).map(
      (c) => [c.name, c.category_id],
    ),
  );
  return {
    people: file.people,
    categories: [...names].sort().map((name) => ({ name, categoryId: chosen.get(name) ?? sameNameCategory(db, name) })),
    currencies: [...new Set(all.map((e) => e.currency))].filter((c) => c !== SHEKEL).sort(),
    bankStart: bankStart(db),
  };
}

function parse(text: unknown): ReturnType<typeof readSplitwise> {
  check(typeof text === "string");
  if (text.length > SHARED_FILE_MAX) throw new CodedError("FILE_NOT_SPLITWISE");
  return readSplitwise(text);
}

function sameNameCategory(db: Db, name: string): number | null {
  const row = db
    .prepare("SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND kind = 'expense' AND archived = 0 ORDER BY id")
    .get(name) as { id: number } | undefined;
  return row?.id ?? null;
}

/** The first day of the bank and card history. */
function bankStart(db: Db): IsoDate | null {
  const row = db
    .prepare(
      `SELECT MIN(t.date) AS day FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE a.kind IN ('bank', 'card') AND t.trashed_at IS NULL`,
    )
    .get() as { day: IsoDate | null };
  return row.day;
}

// ---- Importing ----

interface FileRow extends SharedExpense {
  hash: string;
  seq: number;
}

interface StoredRow {
  id: number;
  dedup_hash: string;
  dedup_seq: number;
  date: IsoDate;
  description: string;
  kind: SharedExpense["kind"];
  gone_at: string | null;
}

interface Plan {
  accountId: number | null;
  start: IsoDate;
  add: FileRow[];
  /** The same row; `gone` when it had left the group and is back. */
  same: { id: number; row: FileRow; gone: boolean }[];
  /** An expense whose numbers changed on Splitwise. */
  change: { id: number; row: FileRow }[];
  remove: number[];
  counts: SharedImportCounts;
  balances: Map<string, number>;
}

/** What an import would do. Saves nothing. */
export function previewSharedImport(db: Db, input: SharedImportInput): SharedImportCounts {
  return plan(db, checkInput(db, input)).counts;
}

export function importShared(db: Db, raw: SharedImportInput, now = new Date()): SharedImportCounts & { accountId: number } {
  const input = checkInput(db, raw);
  const at = now.toISOString();
  return transaction(db, () => {
    const p = plan(db, input);
    const accountId = p.accountId ?? createAccount(db, input.group, at);
    db.prepare(
      `INSERT INTO shared_groups (account_id, me, start_date, imported_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (account_id) DO UPDATE SET me = excluded.me, start_date = excluded.start_date, imported_at = excluded.imported_at`,
    ).run(accountId, input.me, p.start, at);
    saveCurrencies(db, accountId, p.balances, input.rates);
    saveRows(db, accountId, p, at);
    updateAmounts(db, accountId, at);
    applyRulesInTransaction(db, "all", now);
    setSharedCategories(db, input.categories);
    return { ...p.counts, accountId };
  });
}

function checkInput(db: Db, input: SharedImportInput): SharedImportInput {
  check(typeof input === "object" && input !== null);
  check(typeof input.me === "string" && typeof input.group === "string");
  const group = input.group.trim();
  check(group.length > 0 && group.length <= GROUP_NAME_MAX);
  check(input.startDate === null || isIsoDate(input.startDate));
  check(Array.isArray(input.categories) && Array.isArray(input.rates));
  const isSpending = db.prepare("SELECT 1 FROM categories WHERE id = ? AND kind = 'expense'");
  for (const c of input.categories) {
    check(typeof c.name === "string" && c.name !== "");
    check(c.categoryId === null || (isId(c.categoryId) && isSpending.get(c.categoryId) !== undefined));
  }
  for (const r of input.rates) check(isCurrency(r.currency) && isRate(r.rate));
  return { ...input, group };
}

const isCurrency = (value: unknown): value is string => typeof value === "string" && /^[A-Z]{3}$/.test(value) && value !== SHEKEL;
const isRate = (value: unknown): value is number | null =>
  value === null || (Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= RATE_MAX);

function plan(db: Db, input: SharedImportInput): Plan {
  const file = parse(input.text);
  const account = db.prepare("SELECT id FROM accounts WHERE kind = 'shared' AND account_number = ?").get(input.group) as
    | { id: number }
    | undefined;
  const accountId = account?.id ?? null;
  const start = startDate(db, accountId, input.startDate);

  const mine = file.expensesOf(input.me);
  const counted = mine.filter((e) => e.date >= start);
  const sequence = new SequenceCounter();
  const rows = counted.map((e): FileRow => {
    const row = { ...e, description: storedDescription(e) };
    const hash = hashOf(row);
    return { ...row, hash, seq: sequence.next(hash) };
  });

  const stored = accountId === null ? [] : storedRows(db, accountId);
  const deleted = accountId === null ? new Set<string>() : tombstones(db, accountId);
  const key = (hash: string, seq: number): string => `${hash}:${seq}`;
  const byKey = new Map(stored.map((r) => [key(r.dedup_hash, r.dedup_seq), r]));

  const same: Plan["same"] = [];
  let left: FileRow[] = [];
  for (const row of rows) {
    const k = key(row.hash, row.seq);
    const known = byKey.get(k);
    if (known) {
      same.push({ id: known.id, row, gone: known.gone_at !== null });
      byKey.delete(k);
    } else if (!deleted.has(k)) {
      left.push(row);
    }
  }

  // One left on each side with the same day and words: the same expense, edited.
  const what = (r: { date: string; description: string; kind: string }): string => JSON.stringify([r.date, r.description, r.kind]);
  const here = groupBy([...byKey.values()], what);
  const inFile = groupBy(left, what);
  const change: Plan["change"] = [];
  for (const [k, olds] of here) {
    const news = inFile.get(k) ?? [];
    const [old] = olds;
    const [row] = news;
    if (olds.length !== 1 || news.length !== 1 || !old || !row) continue;
    change.push({ id: old.id, row });
    byKey.delete(key(old.dedup_hash, old.dedup_seq));
    left = left.filter((r) => r !== row);
  }
  const remove = [...byKey.values()].filter((r) => r.gone_at === null).map((r) => r.id);

  const rates = new Map([...storedRates(db, accountId), ...input.rates.map((r) => [r.currency, r.rate] as const)]);
  return {
    accountId,
    start,
    add: left,
    same,
    change,
    remove,
    balances: file.balanceOf(input.me),
    counts: {
      added: left.length,
      changed: change.length + same.filter((r) => r.gone).length,
      removed: remove.length,
      same: same.filter((r) => !r.gone).length,
      beforeStart: mine.length - counted.length,
      notInvolving: file.notInvolving(input.me),
      waiting: rows.filter((r) => r.currency !== SHEKEL && r.kind === "expense" && !rates.get(r.currency)).length,
      startDate: start,
    },
  };
}

/** The bank history may reach further back later; it never moves forward on its own. */
function startDate(db: Db, accountId: number | null, chosen: IsoDate | null): IsoDate {
  const saved = db.prepare("SELECT start_date FROM shared_groups WHERE account_id = ?").get(accountId) as
    | { start_date: IsoDate }
    | undefined;
  const days = [saved?.start_date, bankStart(db)].filter((d) => d != null).sort();
  const start = days[0] ?? chosen;
  check(start !== null);
  return start;
}

function storedDescription(e: SharedExpense): string {
  if (e.kind === "payment") return SETTLE_UP;
  return (normalizeDescription(e.description) || e.category || "Splitwise").slice(0, DESCRIPTION_MAX);
}

function hashOf(e: SharedExpense): string {
  return createHash("sha256")
    .update(JSON.stringify(["splitwise", e.kind, e.date, e.description, e.currency, e.cost, e.net]))
    .digest("hex");
}

function storedRows(db: Db, accountId: number): StoredRow[] {
  return db
    .prepare(
      `SELECT t.id, t.dedup_hash, t.dedup_seq, t.date, t.description, t.gone_at, s.kind
       FROM transactions t JOIN shared_expenses s ON s.transaction_id = t.id WHERE t.account_id = ? ORDER BY t.id`,
    )
    .all(accountId) as unknown as StoredRow[];
}

function tombstones(db: Db, accountId: number): Set<string> {
  const rows = db.prepare("SELECT dedup_hash, dedup_seq FROM trash_tombstones WHERE account_id = ?").all(accountId) as {
    dedup_hash: string;
    dedup_seq: number;
  }[];
  return new Set(rows.map((r) => `${r.dedup_hash}:${r.dedup_seq}`));
}

function storedRates(db: Db, accountId: number | null): [string, number | null][] {
  const rows = db.prepare("SELECT currency, rate FROM shared_currencies WHERE account_id = ?").all(accountId) as {
    currency: string;
    rate: number | null;
  }[];
  return rows.map((r) => [r.currency, r.rate]);
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) out.set(keyOf(item), [...(out.get(keyOf(item)) ?? []), item]);
  return out;
}

// ---- Saving ----

function createAccount(db: Db, group: string, at: string): number {
  return Number(
    db
      .prepare(
        `INSERT INTO accounts (provider, kind, account_number, name, created_at, sync_enabled)
         VALUES ('splitwise', 'shared', ?, ?, ?, 0)`,
      )
      .run(group, group, at).lastInsertRowid,
  );
}

function saveCurrencies(db: Db, accountId: number, balances: Map<string, number>, rates: SharedImportInput["rates"]): void {
  const save = db.prepare(
    `INSERT INTO shared_currencies (account_id, currency, balance) VALUES (?, ?, ?)
     ON CONFLICT (account_id, currency) DO UPDATE SET balance = excluded.balance`,
  );
  for (const [currency, balance] of balances) save.run(accountId, currency, balance);
  const setRate = db.prepare("UPDATE shared_currencies SET rate = ? WHERE account_id = ? AND currency = ?");
  for (const r of rates) setRate.run(r.rate, accountId, r.currency);
}

function saveRows(db: Db, accountId: number, p: Plan, at: string): void {
  // A gone row is stored as pending, as for a card charge the bank dropped.
  const gone = db.prepare("UPDATE transactions SET status = 'pending', gone_at = ?, updated_at = ? WHERE id = ?");
  for (const id of p.remove) gone.run(at, at, id);

  const facts = db.prepare(
    `INSERT INTO shared_expenses (transaction_id, kind, category, currency, cost, net, paid) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (transaction_id) DO UPDATE SET category = excluded.category, cost = excluded.cost, net = excluded.net,
       currency = excluded.currency, paid = excluded.paid`,
  );
  const saveFacts = (id: number, r: FileRow) => facts.run(id, r.kind, r.category, r.currency, r.cost, r.net, r.paid);
  const back = db.prepare("UPDATE transactions SET status = 'completed', gone_at = NULL, gone_counted = 0, updated_at = ? WHERE id = ?");
  for (const { id, row, gone: wasGone } of p.same) {
    if (wasGone) back.run(at, id);
    saveFacts(id, row);
  }

  // A changed row may take the key another one leaves, so all let go first.
  const free = db.prepare("UPDATE transactions SET dedup_hash = 'moving:' || id WHERE id = ?");
  for (const { id } of p.change) free.run(id);
  const rekey = db.prepare(
    `UPDATE transactions SET dedup_hash = ?, dedup_seq = ?, status = 'completed', gone_at = NULL, gone_counted = 0,
       updated_at = ? WHERE id = ?`,
  );
  for (const { id, row } of p.change) {
    rekey.run(row.hash, row.seq, at, id);
    saveFacts(id, row);
  }

  // The amount follows in `updateAmounts`. A settle-up moves a debt, so it is internal.
  const insert = db.prepare(
    `INSERT INTO transactions (account_id, date, amount, description, status, internal, dedup_hash, dedup_seq, created_at, updated_at)
     VALUES (?, ?, 0, ?, 'completed', ?, ?, ?, ?, ?)`,
  );
  for (const row of p.add) {
    const { lastInsertRowid } = insert.run(accountId, row.date, row.description, row.kind === "payment" ? 1 : 0, row.hash, row.seq, at, at);
    saveFacts(Number(lastInsertRowid), row);
  }
}

/**
 * Every row's shekels from its Splitwise numbers and the group's rates. A
 * foreign row without a rate is 0 and keeps its own currency beside it, as a
 * card's foreign purchase does before the bank knows the shekels.
 */
function updateAmounts(db: Db, accountId: number, at: string): void {
  const rows = db
    .prepare(
      `SELECT t.id, t.amount, t.original_currency, t.original_amount, s.net, s.currency, c.rate
       FROM transactions t JOIN shared_expenses s ON s.transaction_id = t.id
         LEFT JOIN shared_currencies c ON c.account_id = t.account_id AND c.currency = s.currency
       WHERE t.account_id = ?`,
    )
    .all(accountId) as unknown as {
    id: number;
    amount: Agorot;
    original_currency: string | null;
    original_amount: number | null;
    net: number;
    currency: string;
    rate: number | null;
  }[];
  const update = db.prepare("UPDATE transactions SET amount = ?, original_amount = ?, original_currency = ?, updated_at = ? WHERE id = ?");
  for (const r of rows) {
    const foreign = r.currency !== SHEKEL;
    const amount = foreign ? toShekels(r.net, r.rate) : r.net;
    const original = foreign ? r.net : null;
    const currency = foreign ? r.currency : null;
    if (r.amount === amount && r.original_amount === original && r.original_currency === currency) continue;
    update.run(amount, original, currency, at, r.id);
  }
}

/** Rounded away from zero at the half, the same for money in and out. */
export function toShekels(net: number, rate: number | null): Agorot {
  if (rate === null) return 0;
  const size = Math.round((Math.abs(net) * rate) / RATE_ONE);
  return net < 0 && size > 0 ? -size : size;
}

// ---- The groups ----

export function listSharedGroups(db: Db): SharedGroup[] {
  const groups = db
    .prepare(
      `SELECT a.id, a.name, g.me, g.start_date, g.imported_at,
         (SELECT COUNT(*) FROM transactions t WHERE t.account_id = a.id AND t.trashed_at IS NULL AND t.gone_at IS NULL) AS n
       FROM shared_groups g JOIN accounts a ON a.id = g.account_id ORDER BY a.name, a.id`,
    )
    .all() as { id: number; name: string; me: string; start_date: IsoDate; imported_at: string; n: number }[];
  const currencies = db.prepare(
    `SELECT c.currency, c.balance, c.rate,
       (SELECT COUNT(*) FROM transactions t JOIN shared_expenses s ON s.transaction_id = t.id
        WHERE t.account_id = c.account_id AND s.currency = c.currency AND s.kind = 'expense'
          AND t.trashed_at IS NULL AND t.gone_at IS NULL) AS expenses
     FROM shared_currencies c WHERE c.account_id = ? ORDER BY c.currency <> 'ILS', c.currency`,
  );
  return groups.map((g) => ({
    accountId: g.id,
    name: g.name,
    me: g.me,
    startDate: g.start_date,
    importedAt: g.imported_at,
    rowCount: g.n,
    currencies: (currencies.all(g.id) as { currency: string; balance: number; rate: number | null; expenses: number }[]).map((c) => ({
      currency: c.currency,
      balance: c.balance,
      rate: c.rate,
      waiting: c.currency !== SHEKEL && c.rate === null ? c.expenses : 0,
    })),
  }));
}

/** Shekels for one unit of a group's currency; null takes the rate away and its rows wait again. */
export function setSharedRate(db: Db, accountId: number, currency: string, rate: number | null, now = new Date()): null {
  check(isId(accountId) && isCurrency(currency) && isRate(rate));
  return transaction(db, () => {
    const { changes } = db
      .prepare("UPDATE shared_currencies SET rate = ? WHERE account_id = ? AND currency = ?")
      .run(rate, accountId, currency);
    check(Number(changes) === 1);
    updateAmounts(db, accountId, now.toISOString());
    // A rule may look at the amount.
    applyRulesInTransaction(db, "all", now);
    return null;
  });
}

/** Takes a group and its rows out, Trash included; every total is as if it was never imported. */
export function removeSharedGroup(db: Db, accountId: number): { deleted: number } {
  check(isId(accountId));
  return transaction(db, () => {
    check(db.prepare("SELECT 1 FROM shared_groups WHERE account_id = ?").get(accountId) !== undefined);
    const deleted = Number(db.prepare("DELETE FROM transactions WHERE account_id = ?").run(accountId).changes);
    db.prepare("DELETE FROM trash_tombstones WHERE account_id = ?").run(accountId);
    db.prepare("DELETE FROM shared_groups WHERE account_id = ?").run(accountId);
    // A rule limited to this group keeps its empty account, so it does not start matching other rows.
    db.prepare(
      "DELETE FROM accounts WHERE id = ? AND id NOT IN (SELECT account_id FROM rule_conditions WHERE account_id IS NOT NULL)",
    ).run(accountId);
    return { deleted };
  });
}
