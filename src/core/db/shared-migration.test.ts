import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrate } from "./index";
import { MIGRATIONS } from "./migrations";

/** As it stood before 0022, with a row in every table that points at an account. */
function databaseAt21(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON; CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  for (const m of MIGRATIONS.filter((x) => x.version <= 21)) {
    db.exec(m.sql);
    db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, '')").run(m.version);
  }
  db.exec(`
    INSERT INTO accounts (id, provider, kind, account_number, card_mode, balance, last_synced_at, created_at, sync_enabled)
      VALUES (3, 'discount', 'bank', '111', NULL, 500, 's', 'c', 1), (7, 'visaCal', 'card', '4321', 'credit', NULL, 's', 'c', 0),
             (8, 'cash', 'cash', 'cash', NULL, NULL, NULL, 'c', 0);
    INSERT INTO transactions (account_id, date, amount, description, status, internal, card_bill_account_id, card_bill_style,
        card_bill_date, dedup_hash, dedup_seq, created_at, updated_at)
      VALUES (7, '2026-03-01', -1000, 'coffee', 'completed', 0, NULL, NULL, NULL, 'h1', 0, 'c', 'u'),
             (3, '2026-03-10', -1000, 'bill', 'completed', 1, 7, 'credit', '2026-03-10', 'h2', 0, 'c', 'u');
    INSERT INTO sync_runs (id, provider, synced_at) VALUES (1, 'discount', '2026-03-10T00:00:00Z');
    INSERT INTO balance_snapshots (account_id, balance, taken_at, sync_run_id) VALUES (3, 500, '2026-03-10T00:00:00Z', 1);
    INSERT INTO trash_tombstones (account_id, dedup_hash, dedup_seq, emptied_at) VALUES (7, 'x', 0, 'e');
    INSERT INTO rules (id, name, position, set_excluded, created_at, updated_at) VALUES (1, 'r', 1, 1, '', '');
    INSERT INTO rule_conditions (rule_id, position, kind, account_id) VALUES (1, 1, 'account', 7);`);
  return db;
}

describe("migration 0022 (shared expenses)", () => {
  it("keeps every account and everything that points at one", () => {
    const db = databaseAt21();
    const read = () =>
      ["accounts", "transactions", "balance_snapshots", "trash_tombstones", "rule_conditions"].map((t) => db.prepare(`SELECT * FROM ${t}`).all().map(({ moved_to, ...rest }) => (void moved_to, rest))); // 0026 (spec 66)
    const before = read();
    migrate(db);
    expect(read()).toEqual(before);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(() => db.exec("DELETE FROM accounts WHERE id = 3")).toThrow();
  });

  it("allows shared groups that never sync, and still one cash wallet", () => {
    const db = databaseAt21();
    migrate(db);
    const add = (provider: string, kind: string, number: string, sync: number) =>
      db.exec(`INSERT INTO accounts (provider, kind, account_number, created_at, sync_enabled) VALUES ('${provider}', '${kind}', '${number}', 'c', ${sync})`);
    add("splitwise", "shared", "Flat", 0);
    add("splitwise", "shared", "Trip", 0);
    expect(() => add("splitwise", "shared", "Flat", 0)).toThrow();
    expect(() => add("splitwise", "shared", "Third", 1)).toThrow();
    expect(() => add("cash", "cash", "other", 0)).toThrow();
  });
});

describe("migration 0027 (payback choices)", () => {
  it("keeps the links from before as the user's own", () => {
    const db = databaseAt21();
    for (const m of MIGRATIONS.filter((x) => x.version > 21 && x.version < 27)) {
      db.exec(`BEGIN; ${m.sql}; COMMIT`);
      db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, '')").run(m.version);
    }
    db.exec(`
      INSERT INTO shared_expenses (transaction_id, kind, category, currency, cost, net) VALUES (2, 'payment', 'Payment', 'ILS', 1000, 1000);
      INSERT INTO shared_links (bank_id, shared_id, counted) VALUES (1, 2, 0);`);
    migrate(db);
    expect(db.prepare("SELECT bank_id, shared_id, by_hand FROM shared_links").all()).toEqual([{ bank_id: 1, shared_id: 2, by_hand: 1 }]);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });
});
