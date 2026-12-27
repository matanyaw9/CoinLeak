// Migration 0021 (spec 59): every existing row keeps what it had and starts not
// counted, and a backup and a restore carry the user's choice.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { updateTransactions } from "@core/ledger";
import { migrate, openDatabase, writeBackup, type Db } from "./index";
import { MIGRATIONS } from "./migrations";
import { trimRestored } from "./restore";

const ROW = `INSERT INTO transactions (id, account_id, date, amount, description, status, gone_at, dedup_hash, dedup_seq, created_at, updated_at)
  VALUES (?, 1, '2026-03-01', -100, 'x', ?, ?, ?, 0, 'c', 'u')`;
const ACCOUNT = `INSERT INTO accounts (id, provider, kind, account_number, created_at) VALUES (1, 'discount', 'bank', '111', 'c')`;

function databaseAt20(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  for (const m of MIGRATIONS.filter((x) => x.version <= 20)) {
    db.exec(m.sql);
    db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, '')").run(m.version);
  }
  db.exec(ACCOUNT);
  db.prepare(ROW).run(1, "completed", null, "h1");
  db.prepare(ROW).run(2, "pending", "g", "h2");
  return db;
}

describe("migration 0021 (count a dropped charge)", () => {
  it("keeps every row, none of them counted anyway", () => {
    const db = databaseAt20();
    const before = db.prepare("SELECT * FROM transactions ORDER BY id").all();
    migrate(db);
    const after = db.prepare("SELECT * FROM transactions ORDER BY id").all() as Record<string, unknown>[];
    expect(after.map((r) => r.gone_counted)).toEqual([0, 0]);
    expect(after.map(({ gone_counted, moved_to, ...rest }) => (void gone_counted, void moved_to, rest))).toEqual(before);
  });

  it("refuses a value that is not 0 or 1", () => {
    const db = databaseAt20();
    migrate(db);
    expect(() => db.prepare("UPDATE transactions SET gone_counted = 2 WHERE id = 2").run()).toThrow();
    expect(() => db.prepare("UPDATE transactions SET gone_counted = NULL WHERE id = 2").run()).toThrow();
  });
});

const dirs: string[] = [];
const open: Db[] = [];
afterEach(() => {
  for (const db of open.splice(0)) if (db.isOpen) db.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("a backup and a restore", () => {
  it("keep a dropped row counted, also when rules and categories are not brought over", () => {
    const dir = mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-gonecounted-"));
    dirs.push(dir);
    const db = openDatabase(join(dir, "profile.db"));
    open.push(db);
    db.exec(ACCOUNT);
    db.prepare(ROW).run(1, "pending", "g", "h1");
    updateTransactions(db, [1], { goneCounted: true });
    const file = join(dir, "backup.db");
    writeBackup(db, file);
    const restored = openDatabase(file);
    open.push(restored);
    trimRestored(restored, { transactions: true, rules: false, categories: false });
    expect(restored.prepare("SELECT gone_at, gone_counted FROM transactions WHERE id = 1").get()).toEqual({
      gone_at: "g",
      gone_counted: 1,
    });
  });
});
