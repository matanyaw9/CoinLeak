// Saves one provider's download: upserts its accounts, adds rows that are new,
// settles pending rows in place (exactly or with drift), marks pending rows the
// download no longer has as gone, then rematches card bills. One transaction.
// Accounts the user removed from syncing (spec 15) are left exactly as they are.
// Keeps each balance the bank sent (spec 24). A bank's own file goes into one
// account through the same steps (spec 72).
// Rules: REQUIREMENTS section 5 and spec 04. User fields are never written.

import { CodedError } from "@shared/errors";
import { PROVIDER_IDS, providerKind } from "@shared/providers";
import type {
  AccountKind,
  IsoDate,
  ProviderId,
  ScrapedAccount,
  ScrapedTransaction,
  SyncResult,
  TxnSource,
} from "@shared/types";
import { transaction, type Db } from "../db";
import { applyRulesInTransaction } from "../rules/engine";
import { applyCardBills } from "./card-bills";
import { isIsoDate } from "./dates";
import { SequenceCounter, dedupHash, normalizeDescription } from "./dedup";
import { planPending, type OpenRow, type PendingPlan } from "./pending";
import { applyPaidWith } from "./paid-with";

/** Bank or card, per provider: from the registry (spec 08). */
export const PROVIDER_KIND: Readonly<Record<ProviderId, AccountKind>> = Object.fromEntries(
  PROVIDER_IDS.map((id) => [id, providerKind(id)]),
) as Record<ProviderId, AccountKind>;

export interface IngestOptions {
  now: Date;
  /** Needed only when `accounts` is empty. */
  provider?: ProviderId;
  /** First day the sync asked the bank for. Without it, each account's
   *  earliest downloaded day. Only pending rows from then on can be gone. */
  since?: IsoDate;
  /** False when the download's pending rows cannot be trusted to be complete
   *  (spec 06): rows still settle with drift, but nothing new becomes gone. */
  judgePending?: boolean;
}

/** One downloaded row with its dedup key. */
interface Incoming {
  t: ScrapedTransaction;
  hash: string;
  seq: number;
}

interface Counts {
  newRows: number;
  updatedRows: number;
}

export function ingest(db: Db, accounts: ScrapedAccount[], opts: IngestOptions): SyncResult {
  const provider = opts.provider ?? accounts[0]?.provider;
  if (!provider || !Object.hasOwn(PROVIDER_KIND, provider)) throw new CodedError("BAD_REQUEST");
  for (const a of accounts) assertAccount(a, provider);
  if (opts.since !== undefined && !isIsoDate(opts.since)) throw new CodedError("BAD_REQUEST");
  if (opts.judgePending !== undefined && typeof opts.judgePending !== "boolean") throw new CodedError("BAD_REQUEST");
  const now = opts.now.toISOString();

  return transaction(db, () => {
    const removed = db.prepare("SELECT 1 FROM accounts WHERE provider = ? AND account_number = ? AND sync_enabled = 0");
    const syncing = accounts.filter((a) => removed.get(provider, a.accountNumber) === undefined);
    const runId = Number(
      db.prepare("INSERT INTO sync_runs (provider, synced_at) VALUES (?, ?)").run(provider, now).lastInsertRowid,
    );

    // Per account, so a card listed twice in one download still counts copies once.
    const downloads = new Map<number, { counter: SequenceCounter; rows: Incoming[] }>();
    for (const account of syncing) {
      const accountId = upsertAccount(db, provider, account, now);
      if (account.balance !== null) saveBalance(db, accountId, account.balance, now, runId);
      const download = downloads.get(accountId) ?? { counter: new SequenceCounter(), rows: [] };
      downloads.set(accountId, download);
      for (const t of account.transactions) {
        const hash = dedupHash(provider, account.accountNumber, t);
        download.rows.push({ t, hash, seq: download.counter.next(hash) });
      }
    }

    const counts: Counts = { newRows: 0, updatedRows: 0 };
    for (const [accountId, { rows }] of downloads) {
      const windowStart = opts.judgePending === false ? null : (opts.since ?? earliestDate(rows));
      saveAccount(db, { accountId, runId, source: "sync", now, windowStart }, rows, counts);
    }

    applyAutomatic(db, opts.now);
    db.prepare("UPDATE sync_runs SET accounts = ?, new_rows = ?, updated_rows = ? WHERE id = ?").run(
      syncing.length,
      counts.newRows,
      counts.updatedRows,
      runId,
    );
    return { provider, accounts: syncing.length, ...counts };
  });
}

/** Everything CoinLeak decides by itself, after rows come in or go out. */
export function applyAutomatic(db: Db, now: Date): void {
  applyCardBills(db);
  // All rows, not only the new ones: a row settled with drift keeps its old
  // run but may now fall in a rule's amount range. Cheap: rows times rules.
  applyRulesInTransaction(db, "all", now);
  // spec 55: Bit and PayBox, guessed from the bank's text; a value the user chose stays.
  applyPaidWith(db);
}

interface SaveContext {
  accountId: number;
  /** Null for a bank's own file, which is no sync. */
  runId: number | null;
  source: TxnSource;
  now: string;
  windowStart: IsoDate | null;
}

interface StoredPending {
  id: number;
  date: IsoDate;
  amount: number;
  original_amount: number | null;
  original_currency: string | null;
  description: string;
  installment_number: number | null;
  installment_total: number | null;
  gone_at: string | null;
}

/**
 * One account's rows, in three steps. Exact matches first: a pending or gone
 * row takes the download's status. Then the stored pending rows left over
 * settle with drift or become gone (see `planPending`). Then every downloaded
 * row nobody claimed is inserted. Completed rows never change, except one read
 * from a bank's file, which takes the bank's facts when a sync brings it.
 * A gone row the download has again also loses the user's "count anyway"
 * (spec 59): it is a live row and counts once, by the normal rules.
 */
function saveAccount(db: Db, ctx: SaveContext, rows: Incoming[], counts: Counts): void {
  const { accountId, now } = ctx;
  const find = db.prepare(
    "SELECT id, status, gone_at, source FROM transactions WHERE account_id = ? AND dedup_hash = ? AND dedup_seq = ?",
  );
  // spec 72: a row read from a file may differ in what the hash holds (a file has
  // no installment numbers), so it is found by day, amount and description.
  const fromFile = db.prepare(
    "SELECT id, description FROM transactions WHERE account_id = ? AND source = 'file' AND date = ? AND amount = ? ORDER BY id",
  );
  const adopt = db.prepare(
    `UPDATE transactions SET source = 'sync', processed_date = COALESCE(?, processed_date), identifier = ?,
       installment_number = ?, installment_total = ?, dedup_hash = ?, dedup_seq = ?, updated_at = ? WHERE id = ?`,
  );
  /** The sync has this file row too: from now on it is the bank's. */
  const adoptRow = (id: number, { t, hash, seq }: Incoming) => {
    if (t.status !== "completed") return;
    adopt.run(t.processedDate, t.identifier, t.installment?.number ?? null, t.installment?.total ?? null, hash, seq, now, id);
  };
  const settle = db.prepare(
    `UPDATE transactions SET status = 'completed', processed_date = ?, identifier = ?, gone_at = NULL, gone_counted = 0, updated_at = ?
     WHERE id = ?`,
  );
  const revive = db.prepare("UPDATE transactions SET gone_at = NULL, gone_counted = 0, updated_at = ? WHERE id = ?");
  // A row the user deleted by emptying the Trash counts as already present.
  const tombstoned = db.prepare(
    "SELECT 1 FROM trash_tombstones WHERE account_id = ? AND dedup_hash = ? AND dedup_seq = ?",
  );

  const matched = new Set<number>();
  const fresh: Incoming[] = [];
  for (const row of rows) {
    const existing = find.get(accountId, row.hash, row.seq) as
      | { id: number; status: string; gone_at: string | null; source: TxnSource }
      | undefined;
    if (!existing) {
      if (tombstoned.get(accountId, row.hash, row.seq) !== undefined) continue;
      const filed = (fromFile.all(accountId, row.t.date, row.t.amount) as { id: number; description: string }[]).find(
        (f) => !matched.has(f.id) && normalizeDescription(f.description) === normalizeDescription(row.t.description),
      );
      if (!filed) {
        fresh.push(row);
        continue;
      }
      matched.add(filed.id);
      adoptRow(filed.id, row);
      continue;
    }
    matched.add(existing.id);
    if (existing.source === "file") adoptRow(existing.id, row);
    if (existing.status !== "pending") continue;
    if (row.t.status === "completed") {
      settle.run(row.t.processedDate, row.t.identifier, now, existing.id);
      counts.updatedRows++;
    } else if (existing.gone_at !== null) {
      revive.run(now, existing.id);
      counts.updatedRows++;
    }
  }

  const open = pendingRows(db, accountId).filter((r) => !matched.has(r.id));
  const completed = fresh.filter((r) => r.t.status === "completed");
  const plan = planPending(open, completed.map((r) => r.t), ctx.windowStart);
  savePlan(db, ctx, plan, completed, fresh, counts);
}

function pendingRows(db: Db, accountId: number): OpenRow[] {
  const stored = db
    .prepare(
      `SELECT id, date, amount, original_amount, original_currency, description, installment_number,
         installment_total, gone_at
       FROM transactions WHERE account_id = ? AND status = 'pending' ORDER BY id`,
    )
    .all(accountId) as unknown as StoredPending[];
  return stored.map(toOpenRow);
}

/** Settles and marks gone what `plan` says, then inserts the rows of `fresh` that settled nothing. Answers with their ids. */
function savePlan(db: Db, ctx: SaveContext, plan: PendingPlan, completed: Incoming[], fresh: Incoming[], counts: Counts): number[] {
  const { accountId, now } = ctx;
  const drift = db.prepare(
    `UPDATE transactions SET amount = ?, date = ?, processed_date = ?, original_amount = ?, original_currency = ?,
       status = 'completed', identifier = ?, dedup_hash = ?, dedup_seq = ?, source = ?, gone_at = NULL, gone_counted = 0,
       updated_at = ?
     WHERE id = ?`,
  );
  const claimed = new Set<Incoming>();
  for (const [id, index] of plan.settle) {
    const row = completed[index] as Incoming;
    const { t, hash, seq } = row;
    drift.run(t.amount, t.date, t.processedDate, t.originalAmount, t.originalCurrency, t.identifier, hash, seq, ctx.source, now, id);
    claimed.add(row);
    counts.updatedRows++;
  }

  const markGone = db.prepare("UPDATE transactions SET gone_at = ?, updated_at = ? WHERE id = ? AND gone_at IS NULL");
  for (const id of plan.gone) counts.updatedRows += Number(markGone.run(now, now, id).changes);

  const insert = db.prepare(
    `INSERT INTO transactions (account_id, date, processed_date, amount, original_amount, original_currency,
       description, memo, status, installment_number, installment_total, identifier,
       dedup_hash, dedup_seq, sync_run_id, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const added: number[] = [];
  for (const row of fresh) {
    if (claimed.has(row)) continue;
    const t = row.t;
    const { lastInsertRowid } = insert.run(
      accountId,
      t.date,
      t.processedDate,
      t.amount,
      t.originalAmount,
      t.originalCurrency,
      t.description,
      t.memo,
      t.status,
      t.installment?.number ?? null,
      t.installment?.total ?? null,
      t.identifier,
      row.hash,
      row.seq,
      ctx.runId,
      ctx.source,
      now,
      now,
    );
    added.push(Number(lastInsertRowid));
    counts.newRows++;
  }
  return added;
}

// ---- A bank's own file (spec 72) ----

/** What a file's rows would do to the one account they belong to. */
export interface FilePlan {
  /** Rows of the file the account already has. */
  already: number;
  /** Rows of the file it does not have, each with a free dedup key. */
  fresh: Incoming[];
  /** Pending rows here (by id) that a fresh row completes, as a sync would (spec 04): the index into `fresh`. */
  settle: Map<number, number>;
}

/**
 * A file row is one already here when the day, the amount and the description
 * are the same, whatever brought it: each stored row stands for one row of the
 * file, so two identical purchases on one day stay two. Rows in Trash, or
 * emptied from it, count as here. A dropped row that counts nowhere does not.
 * A pending row is not "here": the file's completed row settles it below.
 * Saves nothing.
 */
export function planFile(db: Db, accountId: number, rows: ScrapedTransaction[]): FilePlan {
  const account = db.prepare("SELECT provider, account_number FROM accounts WHERE id = ?").get(accountId) as
    | { provider: ProviderId; account_number: string }
    | undefined;
  if (!account || !rows.every(isValidTransaction)) throw new CodedError("BAD_REQUEST");

  const keyOf = (r: { date: string; amount: number; description: string }): string =>
    JSON.stringify([r.date, r.amount, normalizeDescription(r.description)]);
  const stored = db
    .prepare(
      `SELECT id, date, amount, description FROM transactions
       WHERE account_id = ? AND (gone_at IS NULL OR gone_counted = 1)
         AND (status = 'completed' OR gone_at IS NOT NULL) ORDER BY id`,
    )
    .all(accountId) as { id: number; date: IsoDate; amount: number; description: string }[];
  const here = new Map<string, number[]>();
  for (const r of stored) here.set(keyOf(r), [...(here.get(keyOf(r)) ?? []), r.id]);

  const emptied = db.prepare("SELECT COUNT(*) AS n FROM trash_tombstones WHERE account_id = ? AND dedup_hash = ?");
  const taken = db.prepare(
    `SELECT 1 FROM transactions WHERE account_id = ?1 AND dedup_hash = ?2 AND dedup_seq = ?3
     UNION ALL SELECT 1 FROM trash_tombstones WHERE account_id = ?1 AND dedup_hash = ?2 AND dedup_seq = ?3`,
  );
  /** Per key, the copies deleted for good that no file row has stood for yet. */
  const deleted = new Map<string, number>();
  const nextSeq = new Map<string, number>();
  const claimed = new Set<number>();
  const fresh: Incoming[] = [];
  let already = 0;
  for (const t of rows) {
    const id = here.get(keyOf(t))?.shift();
    if (id !== undefined) {
      claimed.add(id);
      already++;
      continue;
    }
    const hash = dedupHash(account.provider, account.account_number, t);
    const gone = deleted.get(hash) ?? (emptied.get(accountId, hash) as { n: number }).n;
    if (gone > 0) {
      deleted.set(hash, gone - 1);
      already++;
      continue;
    }
    let seq = nextSeq.get(hash) ?? 0;
    while (taken.get(accountId, hash, seq) !== undefined) seq++;
    nextSeq.set(hash, seq + 1);
    fresh.push({ t, hash, seq });
  }

  // No pending row from after the file's last day: an older file says nothing
  // about a purchase made after it.
  const last = rows.reduce((day, r) => (r.date > day ? r.date : day), "");
  const open = pendingRows(db, accountId).filter((r) => !claimed.has(r.id) && r.date <= last);
  const { settle } = planPending(open, fresh.map((r) => r.t), null);
  return { already, fresh, settle };
}

/** Saves a file's rows. The caller holds the transaction. Answers with the plan and the ids of the added rows. */
export function ingestFile(db: Db, accountId: number, rows: ScrapedTransaction[], now: Date): FilePlan & { added: number[] } {
  const plan = planFile(db, accountId, rows);
  const ctx: SaveContext = { accountId, runId: null, source: "file", now: now.toISOString(), windowStart: null };
  const added = savePlan(db, ctx, { settle: plan.settle, gone: [] }, plan.fresh, plan.fresh, { newRows: 0, updatedRows: 0 });
  applyAutomatic(db, now);
  return { ...plan, added };
}

function toOpenRow(r: StoredPending): OpenRow {
  return {
    id: r.id,
    date: r.date,
    amount: r.amount,
    originalAmount: r.original_amount,
    originalCurrency: r.original_currency,
    description: r.description,
    installment:
      r.installment_number !== null && r.installment_total !== null
        ? { number: r.installment_number, total: r.installment_total }
        : null,
    gone: r.gone_at !== null,
  };
}

function earliestDate(rows: Incoming[]): IsoDate | null {
  let earliest: IsoDate | null = null;
  for (const { t } of rows) if (earliest === null || t.date < earliest) earliest = t.date;
  return earliest;
}

/** Creates the account on first sight. Later syncs only refresh balance and
 *  sync time; name and card mode belong to the user. */
function upsertAccount(db: Db, provider: ProviderId, a: ScrapedAccount, now: string): number {
  const kind = PROVIDER_KIND[provider];
  adoptFileAccount(db, provider, a.accountNumber);
  const row = db
    .prepare(
      `INSERT INTO accounts (provider, kind, account_number, card_mode, balance, last_synced_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (provider, account_number) DO UPDATE SET
         balance = COALESCE(excluded.balance, accounts.balance),
         last_synced_at = excluded.last_synced_at
       RETURNING id`,
    )
    .get(provider, kind, a.accountNumber, kind === "card" ? "credit" : null, a.balance, now, now) as { id: number };
  return row.id;
}

/** Only the digits of an account number: files and syncs write it differently. */
export function numberDigits(number: string): string {
  return number.replace(/\D/g, "");
}

/**
 * Spec 72: an account made by importing a file, never synced, whose number is
 * the end of the one this sync brings (a file may give only the last digits,
 * the library writes "bank-branch-account") becomes the synced account, so the
 * same purchases do not land in two accounts. Only when exactly one fits.
 */
function adoptFileAccount(db: Db, provider: ProviderId, accountNumber: string): void {
  if (db.prepare("SELECT 1 FROM accounts WHERE provider = ? AND account_number = ?").get(provider, accountNumber)) return;
  const synced = numberDigits(accountNumber);
  const fits = (
    db.prepare("SELECT id, account_number FROM accounts WHERE provider = ? AND last_synced_at IS NULL").all(provider) as {
      id: number;
      account_number: string;
    }[]
  ).filter((r) => {
    const digits = numberDigits(r.account_number);
    return digits.length >= 4 && synced.endsWith(digits);
  });
  const [only] = fits;
  if (fits.length !== 1 || !only) return;
  db.prepare("UPDATE accounts SET account_number = ? WHERE id = ?").run(accountNumber, only.id);
}

/** Keeps the balance the bank sent with this sync (spec 24). An account
 *  listed twice in one download keeps the last balance, like `accounts`. */
function saveBalance(db: Db, accountId: number, balance: number, now: string, runId: number): void {
  db.prepare(
    `INSERT INTO balance_snapshots (account_id, balance, taken_at, sync_run_id) VALUES (?, ?, ?, ?)
     ON CONFLICT (account_id, sync_run_id) DO UPDATE SET balance = excluded.balance`,
  ).run(accountId, balance, now, runId);
}

// The download comes from our own sync module, but a bad row must stop the
// save (nothing written) rather than be skipped or stored as a float.
function assertAccount(a: ScrapedAccount, provider: ProviderId): void {
  const ok =
    a.provider === provider &&
    typeof a.accountNumber === "string" &&
    a.accountNumber.trim() !== "" &&
    (a.balance === null || Number.isSafeInteger(a.balance)) &&
    Array.isArray(a.transactions) &&
    a.transactions.every(isValidTransaction);
  if (!ok) throw new CodedError("BAD_REQUEST");
}

function isValidTransaction(t: ScrapedTransaction): boolean {
  const optionalText = (v: unknown): boolean => v === null || typeof v === "string";
  const inst = t.installment;
  return (
    isIsoDate(t.date) &&
    (t.processedDate === null || isIsoDate(t.processedDate)) &&
    Number.isSafeInteger(t.amount) &&
    (t.originalAmount === null || Number.isSafeInteger(t.originalAmount)) &&
    optionalText(t.originalCurrency) &&
    typeof t.description === "string" &&
    optionalText(t.memo) &&
    optionalText(t.identifier) &&
    (t.status === "pending" || t.status === "completed") &&
    (inst === null || (Number.isSafeInteger(inst.number) && Number.isSafeInteger(inst.total)))
  );
}
