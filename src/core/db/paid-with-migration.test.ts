// Migration 0020 (spec 55): every existing row keeps what it had and starts
// with no "paid with", rows typed into the cash wallet start as Cash, and a
// backup carries the new columns.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { updateTransactions } from "@core/ledger";
import { migrate, openDatabase, writeBackup, type Db } from "./index";
import { MIGRATIONS } from "./migrations";

function databaseAt19(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  for (const m of MIGRATIONS.filter((x) => x.version <= 19)) {
    db.exec(m.sql);
    db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, '')").run(m.version);
  }
  db.exec(`INSERT INTO accounts (id, provider, kind, account_number, card_mode, balance, last_synced_at, created_at, sync_enabled)
    VALUES (1, 'discount', 'bank', '111', NULL, 500, 's', 'c', 1), (2, 'cash', 'cash', 'wallet', NULL, NULL, NULL, 'c', 0)`);
  const insert = db.prepare(
    `INSERT INTO transactions (id, account_id, date, amount, description, status, source, dedup_hash, dedup_seq, created_at, updated_at)
     VALUES (?, ?, '2026-03-01', ?, ?, 'completed', ?, ?, 0, 'c', 'u')`,
  );
  insert.run(1, 1, -10000, "pizza", "sync", "h1");
  insert.run(2, 1, 5000, "friend", "sync", "h2");
  insert.run(3, 2, -2000, "coffee", "manual", "m1");
  return db;
}

const labels = (db: DatabaseSync) =>
  db.prepare("SELECT id, paid_with, paid_with_source FROM transactions ORDER BY id").all() as {
    id: number;
    paid_with: string | null;
    paid_with_source: string | null;
  }[];

describe("migration 0020 (paid with)", () => {
  it("keeps every row, and gives old rows no value but the cash rows Cash", () => {
    const db = databaseAt19();
    const before = db.prepare("SELECT * FROM transactions ORDER BY id").all();
    migrate(db);
    expect(labels(db)).toEqual([
      { id: 1, paid_with: null, paid_with_source: null },
      { id: 2, paid_with: null, paid_with_source: null },
      { id: 3, paid_with: "cash", paid_with_source: "auto" },
    ]);
    const after = db.prepare("SELECT * FROM transactions ORDER BY id").all() as Record<string, unknown>[];
    expect(after.map(({ paid_with, paid_with_source, gone_counted, moved_to, ...rest }) => (void paid_with, void paid_with_source, void gone_counted, void moved_to, rest))).toEqual(before);
  });

  it("refuses a value that is not on the list, or a source that is not user or auto", () => {
    const db = databaseAt19();
    migrate(db);
    expect(() => db.prepare("UPDATE transactions SET paid_with = 'bitcoin' WHERE id = 1").run()).toThrow();
    expect(() => db.prepare("UPDATE transactions SET paid_with_source = 'robot' WHERE id = 1").run()).toThrow();
    db.prepare("UPDATE transactions SET paid_with = 'standing_order', paid_with_source = 'user' WHERE id = 1").run();
  });

  it("makes a row typed in later Cash too", () => {
    const db = databaseAt19();
    migrate(db);
    db.prepare(
      `INSERT INTO transactions (id, account_id, date, amount, description, status, source, dedup_hash, dedup_seq, created_at, updated_at)
       VALUES (9, 2, '2026-03-02', -500, 'bun', 'completed', 'manual', 'm9', 0, 'c', 'u')`,
    ).run();
    expect(labels(db).find((r) => r.id === 9)).toEqual({ id: 9, paid_with: "cash", paid_with_source: "auto" });
  });
});

const dirs: string[] = [];
const open: Db[] = [];
afterEach(() => {
  for (const db of open.splice(0)) if (db.isOpen) db.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("a backup (spec 39)", () => {
  it("keeps paid with and who chose it", () => {
    const dir = mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-paidwith-"));
    dirs.push(dir);
    const db = openDatabase(join(dir, "profile.db"));
    open.push(db);
    db.exec(`INSERT INTO accounts (id, provider, kind, account_number, created_at) VALUES (1, 'discount', 'bank', '111', 'c')`);
    db.exec(`INSERT INTO transactions (id, account_id, date, amount, description, status, dedup_hash, dedup_seq, created_at, updated_at)
      VALUES (1, 1, '2026-03-01', -100, 'x', 'completed', 'h', 0, 'c', 'u')`);
    updateTransactions(db, [1], { paidWith: "bit" });
    const file = join(dir, "backup.db");
    writeBackup(db, file);
    const copy = new DatabaseSync(file);
    expect(copy.prepare("SELECT paid_with, paid_with_source FROM transactions WHERE id = 1").get()).toEqual({
      paid_with: "bit",
      paid_with_source: "user",
    });
    copy.close();
  });
});
