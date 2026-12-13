// Data from before CoinLeak files (specs 56, 57): what is listed, and saving
// one profile to the chosen file, with the old databases left as they are.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkBackup, openDatabase } from "@core/db";
import { ingest, trashTransactions } from "@core/ledger";
import { bank, NOW, txn } from "@core/testing/ledger";
import { fileName, listOldProfiles, markOldProfileSaved, writeOldProfile } from "./profiles";

let root: string;
let dataDir: string;
/** Stands for the folder the user picks. */
let folder: string;

beforeEach(() => {
  root = mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-old-"));
  dataDir = join(root, "data");
  folder = join(root, "Finance");
  mkdirSync(dataDir);
  mkdirSync(folder);
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

/** An old profile's database with these rows, last used on `used`. */
function database(file: string, rows: string[], used = new Date(2026, 0, 1)): void {
  const db = openDatabase(join(dataDir, file));
  ingest(db, [bank(rows.map((description, i) => txn({ date: "2026-03-02", amount: -5000 - i, description })))], { now: NOW });
  db.close();
  utimesSync(join(dataDir, file), used, used);
}

const profile = (id: string, name: string, file: string, demo = false) => ({ id, name, file, demo });

function list(current: string, ...profiles: ReturnType<typeof profile>[]): void {
  writeFileSync(join(dataDir, "profiles.json"), JSON.stringify({ current, profiles }));
}

function rowsIn(path: string): string[] {
  checkBackup(path);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return (db.prepare("SELECT description FROM transactions").all() as { description: string }[]).map((r) => r.description);
  } finally {
    db.close();
  }
}

const code = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
};

describe("data from before", () => {
  it("is nothing on a fresh install, and nothing is written", () => {
    expect(listOldProfiles(dataDir)).toEqual([]);
    expect(readdirSync(dataDir)).toEqual([]);
  });

  it("is Me for the data from before profiles", () => {
    database("coinleak.db", ["rent", "coffee"]);
    expect(listOldProfiles(dataDir)).toEqual([{ id: "me", name: "Me", transactions: 2 }]);
  });

  it("lists each profile but the Demo, the open one first, then by last use, with its transactions", () => {
    database("coinleak.db", ["mine"], new Date(2026, 0, 1));
    database("profile-p2.db", ["a", "b"], new Date(2026, 2, 1));
    database("demo.db", ["made up"]);
    writeFileSync(join(dataDir, "profile-p4.db"), "damaged");
    utimesSync(join(dataDir, "profile-p4.db"), new Date(2025, 0, 1), new Date(2025, 0, 1));
    list(
      "me",
      profile("me", "Me", "coinleak.db"),
      profile("demo", "Demo", "demo.db", true),
      profile("p2", "Work", "profile-p2.db"),
      profile("p3", "Never opened", "profile-p3.db"),
      profile("p4", "Broken", "profile-p4.db"),
    );
    expect(listOldProfiles(dataDir)).toEqual([
      { id: "me", name: "Me", transactions: 1 },
      { id: "p2", name: "Work", transactions: 2 },
      { id: "p4", name: "Broken", transactions: null },
      { id: "p3", name: "Never opened", transactions: 0 },
    ]);
    expect(existsSync(join(dataDir, "profile-p3.db"))).toBe(false);
  });

  it("does not count rows in Trash", () => {
    database("coinleak.db", ["rent", "coffee"]);
    const db = openDatabase(join(dataDir, "coinleak.db"));
    trashTransactions(db, [(db.prepare("SELECT id FROM transactions LIMIT 1").get() as { id: number }).id]);
    db.close();
    expect(listOldProfiles(dataDir)[0]?.transactions).toBe(1);
  });

  it("writes the chosen file, leaves the old database as it was, and then drops it from the list", () => {
    database("coinleak.db", ["mine"]);
    database("profile-p2.db", ["work"]);
    list("me", profile("me", "Me", "coinleak.db"), profile("p2", "Work", "profile-p2.db"));
    const before = readFileSync(join(dataDir, "coinleak.db"));
    const target = join(folder, "Household.coinleak");

    expect(writeOldProfile(dataDir, "me", target)).toEqual({ transactions: 1 });
    expect(rowsIn(target)).toEqual(["mine"]);
    expect(readFileSync(join(dataDir, "coinleak.db")).equals(before)).toBe(true);
    // Writing alone does not take it off the list.
    expect(listOldProfiles(dataDir).map((p) => p.id)).toContain("me");

    markOldProfileSaved(dataDir, "me");
    expect(listOldProfiles(dataDir).map((p) => p.id)).toEqual(["p2"]);
    expect(code(() => writeOldProfile(dataDir, "me", target))).toBe("BAD_REQUEST");
    expect(readdirSync(dataDir)).toContain("profiles.json");
    expect(readdirSync(folder)).toEqual(["Household.coinleak"]);
  });

  it("writes nothing for the Demo or an unknown profile", () => {
    database("demo.db", ["made up"]);
    list("demo", profile("demo", "Demo", "demo.db", true));
    expect(listOldProfiles(dataDir)).toEqual([]);
    expect(code(() => writeOldProfile(dataDir, "demo", join(folder, "Demo.coinleak")))).toBe("BAD_REQUEST");
    expect(code(() => writeOldProfile(dataDir, "p9", join(folder, "x.coinleak")))).toBe("BAD_REQUEST");
    expect(readdirSync(folder)).toEqual([]);
  });

  it("marks nothing when the write fails", () => {
    database("coinleak.db", ["mine"]);
    const nowhere = join(root, "no such folder", "Me.coinleak");
    expect(code(() => writeOldProfile(dataDir, "me", nowhere))).toBe("FILE_NOT_SAVED");
    expect(listOldProfiles(dataDir).map((p) => p.id)).toEqual(["me"]);
    expect(readdirSync(dataDir)).not.toContain("profiles-moved.json");
    // No folder is made for it.
    expect(existsSync(join(root, "no such folder"))).toBe(false);
  });

  it("says when the profile list cannot be read, and leaves it", () => {
    writeFileSync(join(dataDir, "profiles.json"), "{ not json");
    expect(code(() => listOldProfiles(dataDir))).toBe("DATABASE");
    expect(readFileSync(join(dataDir, "profiles.json"), "utf8")).toBe("{ not json");
  });

  it("refuses a list that points outside the data folder", () => {
    list("me", profile("me", "Me", "../elsewhere.db"));
    expect(code(() => listOldProfiles(dataDir))).toBe("DATABASE");
  });

  it("turns profile names into file names", () => {
    expect(fileName('Home/Work: "A"*')).toBe("Home Work A");
    expect(fileName("..hidden.")).toBe("hidden");
    expect(fileName("///")).toBe("CoinLeak");
    expect(fileName("con")).toBe("CoinLeak con");
    expect(fileName("דנה")).toBe("דנה");
  });
});
