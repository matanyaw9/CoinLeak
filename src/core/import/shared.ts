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
  SharedImportResult,
} from "@shared/types";
import { CodedError } from "@shared/errors";
import { DESCRIPTION_MAX } from "@shared/limits";
import { transaction, type Db } from "../db";
import { isIsoDate } from "../ledger/dates";
import { normalizeDescription, SequenceCounter } from "../ledger/dedup";
import { LEDGER_SQL } from "../ledger/flow";
import { setSharedCategories } from "../ledger/shared-categories";
import { autoRate, historyStart, RATE_ONE, settleShared, toShekels } from "../ledger/shared-match";
import { check, isId } from "../ledger/validate";
import { applyRulesInTransaction } from "../rules/engine";
import { readSplitwise, type SharedExpense, type SplitwiseFile } from "./splitwise";

/** Real exports are far below this; a bigger file is a mistake. */
export const SHARED_FILE_MAX = 5_000_000;
export const GROUP_NAME_MAX = 60;
/** What a settle-up is called here: Splitwise's own text names people. */
export const SETTLE_UP = "Settle-up";
const SHEKEL = "ILS";
/** 1,000 shekels for one unit; anything above is a typing mistake. */
const RATE_MAX = 1_000 * RATE_ONE;

// ---- Reading a file, before anything is saved ----

/** What the import dialog asks about. */
export function readSharedFile(db: Db, text: string): SharedFile {
  const file = parse(text);
  const known = groupOfFile(db, file);
  const all = file.people.flatMap((p) => file.expensesOf(p));
  const names = new Set(all.filter((e) => e.kind === "expense").map((e) => e.category));
  const chosen = new Map(
    (db.prepare("SELECT name, category_id FROM shared_categories").all() as { name: string; category_id: number | null }[]).map(
      (c) => [c.name, c.category_id],
    ),
  );
  // "No category" is a choice too.
  const categoryOf = (name: string) => (chosen.has(name) ? (chosen.get(name) ?? null) : suggestedCategory(db, name));
  return {
    known,
    people: file.people,
    categories: [...names].sort().map((name) => ({ name, categoryId: categoryOf(name) })),
    currencies: [...new Set(all.map((e) => e.currency))]
      .filter((c) => c !== SHEKEL)
      .sort()
      .map((currency) => ({ currency, autoRate: rateFor(db, currency, all) })),
    bankStart: bankStart(db),
  };
}

function parse(text: unknown): ReturnType<typeof readSplitwise> {
  check(typeof text === "string");
  if (text.length > SHARED_FILE_MAX) throw new CodedError("FILE_NOT_SPLITWISE");
  return readSplitwise(text);
}

/** What the user's own purchases say about a currency, around the days of these expenses in it. */
function rateFor(db: Db, currency: string, expenses: SharedExpense[]): number | null {
  const days = expenses.filter((e) => e.currency === currency).map((e) => e.date).sort();
  const [first] = days;
  const last = days.at(-1);
  return first === undefined || last === undefined ? null : autoRate(db, currency, first, last);
}

const BILLS = "Bills & Utilities";
/** The obvious ones among Splitwise's own categories, by the name of the category here. */
const USUAL: Record<string, string> = {
  Rent: "Home Rent",
  Water: BILLS,
  Electricity: BILLS,
  "Heat/gas": BILLS,
  Trash: BILLS,
  "TV/Phone/Internet": BILLS,
  "Utilities - Other": BILLS,
  "Dining out": "Restaurants",
  "Gas/fuel": "Fuel",
  Taxi: "Taxi & rides",
};

/** Only a first choice: the user sees it before the import and can change it. */
function suggestedCategory(db: Db, name: string): number | null {
  const usual = USUAL[name];
  return categoryNamed(db, name) ?? (usual === undefined ? null : categoryNamed(db, usual));
}

function categoryNamed(db: Db, name: string): number | null {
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

/**
 * The group here that this file is of, whatever either is called: at least half
 * of its rows are in the file. A newer export of a group has all of its past.
 * When the user's name is not in it, they may have changed it on Splitwise: `me`
 * is then the person whose numbers fit best, or the old name when two fit alike.
 */
function groupOfFile(db: Db, file: SplitwiseFile): { name: string; me: string } | null {
  const groups = db.prepare("SELECT a.id, a.name, g.me FROM shared_groups g JOIN accounts a ON a.id = g.account_id ORDER BY a.id").all() as {
    id: number;
    name: string;
    me: string;
  }[];
  for (const { id, name, me } of groups) {
    const here = storedRows(db, id).filter((r) => r.gone_at === null);
    const people = (file.people.includes(me) ? [me] : file.people)
      .map((person) => {
        const inFile = new Set(file.expensesOf(person).map((e) => hashOf({ ...e, description: storedDescription(e) })));
        return { person, found: here.filter((r) => inFile.has(r.dedup_hash)).length };
      })
      .sort((a, b) => b.found - a.found);
    const [best, next] = people;
    if (!best || best.found === 0 || best.found * 2 < here.length) continue;
    return { name, me: next?.found === best.found ? me : best.person };
  }
  return null;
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
  exportedOn: IsoDate | null;
  balances: Map<string, number>;
}

/** What an import would do. Saves nothing. */
export function previewSharedImport(db: Db, input: SharedImportInput): SharedImportCounts {
  return plan(db, checkInput(db, input)).counts;
}

export function importShared(db: Db, raw: SharedImportInput, now = new Date()): SharedImportResult {
  const input = checkInput(db, raw);
  const at = now.toISOString();
  return transaction(db, () => {
    const p = plan(db, input);
    // The same expenses twice, or an old file over a newer one: both would make the totals wrong.
    check(p.counts.alreadyIn === null && !p.counts.older);
    const accountId = p.accountId ?? createAccount(db, input.group, at);
    db.prepare(
      `INSERT INTO shared_groups (account_id, me, start_date, imported_at, exported_on) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (account_id) DO UPDATE SET me = excluded.me, start_date = excluded.start_date, imported_at = excluded.imported_at,
         exported_on = COALESCE(excluded.exported_on, exported_on)`,
    ).run(accountId, input.me, p.start, at, p.exportedOn);
    saveCurrencies(db, accountId, p.balances, input.rates);
    saveRows(db, accountId, p, at);
    dropOldCurrencies(db, accountId, p.balances);
    const before = paybacksIn(db, accountId);
    settleShared(db);
    applyRulesInTransaction(db, "all", now);
    setSharedCategories(db, input.categories);
    return { ...p.counts, accountId, paybacks: Math.max(0, paybacksIn(db, accountId) - before) };
  });
}

/** The group's settle-ups that are linked to a bank line. */
function paybacksIn(db: Db, accountId: number): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM shared_links l JOIN transactions t ON t.id = l.shared_id JOIN shared_expenses s ON s.transaction_id = t.id
       WHERE t.account_id = ? AND s.kind = 'payment'`,
    )
    .get(accountId) as { n: number };
  return row.n;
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
  const known = groupOfFile(db, file);
  const last = (db.prepare("SELECT exported_on AS day FROM shared_groups WHERE account_id = ?").get(accountId) as { day: IsoDate | null } | undefined)?.day;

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

  const typed = new Map([...storedRates(db, accountId), ...input.rates.map((r) => [r.currency, r.rate] as const)]);
  const foreign = [...new Set(rows.map((r) => r.currency))].filter((c) => c !== SHEKEL);
  const rates = new Map([[SHEKEL, RATE_ONE], ...foreign.map((c) => [c, typed.get(c) ?? rateFor(db, c, rows)] as const)]);
  const history = historyStart(db);
  const linked = new Set((db.prepare("SELECT shared_id AS id FROM shared_links").all() as { id: number }[]).map((r) => r.id));
  // An expense linked to its payment takes its shekels from there.
  const counting = [...left, ...[...same, ...change].filter((r) => !linked.has(r.id)).map((r) => r.row)].filter(
    (e) => e.kind === "expense" && (e.net < 0 || !isOld(e, history)),
  );
  const paid = left.filter((e) => e.kind === "expense" && e.net > 0);
  const owed = paid.filter((e) => !isOld(e, history));
  const owing = left.filter((e) => e.kind === "expense" && e.net < 0);
  const shekels = (list: SharedExpense[]) => list.reduce((sum, e) => sum + toShekels(Math.abs(e.net), rates.get(e.currency) ?? null), 0);
  const net = (list: SharedExpense[]) => list.reduce((sum, e) => sum + e.net, 0);
  // Everything older than the history here, left out or counted as nothing.
  const before = net(mine.filter((e) => e.date < start)) + net(paid.filter((e) => isOld(e, history)));
  const paybacks = net(left.filter((e) => e.kind === "payment"));
  const balances = file.balanceOf(input.me);
  const sayWhy = accountId === null && [...balances.keys()].join() === SHEKEL && (before !== 0 || paybacks !== 0);
  return {
    accountId,
    start,
    add: left,
    same,
    change,
    remove,
    exportedOn: file.exportedOn,
    balances,
    counts: {
      added: left.length,
      changed: change.length + same.filter((r) => r.gone).length,
      removed: remove.length,
      same: same.filter((r) => !r.gone).length,
      beforeStart: mine.length - counted.length,
      notInvolving: file.notInvolving(input.me),
      waiting: counting.filter((e) => !rates.get(e.currency)).length,
      comesOff: shekels(owed),
      paidByMe: owed.length,
      adds: shekels(owing),
      paidByOthers: owing.length,
      splitwise: sayWhy ? { balance: balances.get(SHEKEL) ?? 0, before, paybacks } : null,
      beforeHistory: paid.length - owed.length,
      startDate: start,
      alreadyIn: known !== null && known.name !== input.group ? known.name : null,
      older: last != null && file.exportedOn !== null && file.exportedOn < last,
    },
  };
}

/** From before the synced history, so its payment is in no total. */
const isOld = (e: SharedExpense, history: IsoDate | null): boolean => history === null || e.date < history;

/**
 * With a bank history, its first day: it may reach further back later, and never
 * moves forward on its own. With none, the day the user chose, else the last one.
 */
function startDate(db: Db, accountId: number | null, chosen: IsoDate | null): IsoDate {
  const saved = db.prepare("SELECT start_date FROM shared_groups WHERE account_id = ?").get(accountId) as
    | { start_date: IsoDate }
    | undefined;
  const bank = bankStart(db);
  const start = bank === null ? (chosen ?? saved?.start_date) : [bank, saved?.start_date ?? bank].sort()[0];
  check(start !== undefined);
  return start;
}

function storedDescription(e: SharedExpense): string {
  if (e.kind === "payment") return SETTLE_UP;
  return (normalizeDescription(e.description) || e.category || "Splitwise").slice(0, DESCRIPTION_MAX);
}

function hashOf(e: Omit<SharedExpense, "people">): string {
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

/** A currency the file no longer has is owed nothing. It goes, unless a row left behind still needs its rate. */
function dropOldCurrencies(db: Db, accountId: number, balances: Map<string, number>): void {
  const current = JSON.stringify([...balances.keys()]);
  db.prepare(
    `DELETE FROM shared_currencies WHERE account_id = ? AND currency NOT IN (SELECT value FROM json_each(?))
       AND currency NOT IN (SELECT s.currency FROM shared_expenses s JOIN transactions t ON t.id = s.transaction_id WHERE t.account_id = ?)`,
  ).run(accountId, current, accountId);
  db.prepare("UPDATE shared_currencies SET balance = 0 WHERE account_id = ? AND currency NOT IN (SELECT value FROM json_each(?))").run(accountId, current);
}

function saveRows(db: Db, accountId: number, p: Plan, at: string): void {
  // A gone row is stored as pending, as for a card charge the bank dropped.
  const gone = db.prepare("UPDATE transactions SET status = 'pending', gone_at = ?, updated_at = ? WHERE id = ?");
  for (const id of p.remove) gone.run(at, at, id);

  const facts = db.prepare(
    `INSERT INTO shared_expenses (transaction_id, kind, category, currency, cost, net, paid, people) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (transaction_id) DO UPDATE SET category = excluded.category, cost = excluded.cost, net = excluded.net,
       currency = excluded.currency, paid = excluded.paid, people = excluded.people`,
  );
  const saveFacts = (id: number, r: FileRow) => facts.run(id, r.kind, r.category, r.currency, r.cost, r.net, r.paid, JSON.stringify(r.people));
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

  // The amount, and whether it counts, follow in `settleShared`.
  const insert = db.prepare(
    `INSERT INTO transactions (account_id, date, amount, description, status, dedup_hash, dedup_seq, created_at, updated_at)
     VALUES (?, ?, 0, ?, 'completed', ?, ?, ?, ?)`,
  );
  for (const row of p.add) {
    const { lastInsertRowid } = insert.run(accountId, row.date, row.description, row.hash, row.seq, at, at);
    saveFacts(Number(lastInsertRowid), row);
  }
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
    `SELECT c.currency, c.balance, c.rate, c.auto_rate AS autoRate,
       (SELECT COUNT(*) FROM transactions t JOIN shared_expenses s ON s.transaction_id = t.id
        WHERE t.account_id = c.account_id AND s.currency = c.currency AND s.kind = 'expense' AND t.internal = 0
          AND t.id NOT IN (SELECT shared_id FROM shared_links) AND t.trashed_at IS NULL AND t.gone_at IS NULL) AS expenses
     FROM shared_currencies c WHERE c.account_id = ? ORDER BY c.currency <> 'ILS', c.currency`,
  );
  // Both sides of what the group does to spending. For a matched payment, what its share leaves out.
  const effect = db.prepare(
    `SELECT COALESCE(SUM(MAX(-change, 0)), 0) AS adds, COALESCE(SUM(MAX(change, 0)), 0) AS comesOff FROM (
       SELECT l.counted AS change FROM (${LEDGER_SQL}) l WHERE l.account_id = ? AND l.flow IN ('spending', 'refund')
       UNION ALL
       SELECT l.counted - l.amount FROM (${LEDGER_SQL}) l JOIN transactions t ON t.id = l.matched_shared_id
       WHERE t.account_id = ? AND l.flow = 'spending')`,
  );
  return groups.map((g) => ({
    ...(effect.get(g.id, g.id) as { adds: Agorot; comesOff: Agorot }),
    accountId: g.id,
    name: g.name,
    me: g.me,
    startDate: g.start_date,
    importedAt: g.imported_at,
    rowCount: g.n,
    currencies: (currencies.all(g.id) as { currency: string; balance: number; rate: number | null; autoRate: number | null; expenses: number }[]).map((c) => ({
      currency: c.currency,
      balance: c.balance,
      rate: c.rate,
      autoRate: c.autoRate,
      waiting: c.currency !== SHEKEL && c.rate === null && c.autoRate === null ? c.expenses : 0,
    })),
  }));
}

/** Shekels for one unit of a group's currency; null goes back to the rate of the user's own purchases, if any. */
export function setSharedRate(db: Db, accountId: number, currency: string, rate: number | null, now = new Date()): null {
  check(isId(accountId) && isCurrency(currency) && isRate(rate));
  return transaction(db, () => {
    const { changes } = db
      .prepare("UPDATE shared_currencies SET rate = ? WHERE account_id = ? AND currency = ?")
      .run(rate, accountId, currency);
    check(Number(changes) === 1);
    settleShared(db);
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
