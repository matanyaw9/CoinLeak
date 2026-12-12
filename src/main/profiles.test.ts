// The one-time move from profiles to CoinLeak files (spec 56): every profile
// but the Demo, under its own name, once; a failure is named and tried again.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkBackup, openDatabase } from "@core/db";
import { ingest } from "@core/ledger";
import { bank, NOW, txn } from "@core/testing/ledger";
import { fileName, moveProfiles } from "./profiles";

let root: string;
let dataDir: string;
let folder: string;

beforeEach(() => {
  root = mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-move-"));
  dataDir = join(root, "data");
  folder = join(root, "Documents", "CoinLeak");
  mkdirSync(dataDir);
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

/** An old profile's database with one row, last used on `used`. */
function database(file: string, row: string, used = new Date(2026, 0, 1)): void {
  const db = openDatabase(join(dataDir, file));
  ingest(db, [bank([txn({ date: "2026-03-02", amount: -5000, description: row })])], { now: NOW });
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

describe("moving from profiles", () => {
  it("does nothing on a fresh install", () => {
    expect(moveProfiles(dataDir, folder)).toBeNull();
    expect(readdirSync(dataDir)).toEqual([]);
  });

  it("moves the data from before profiles as Me", () => {
    database("coinleak.db", "rent");
    expect(moveProfiles(dataDir, folder)).toEqual({ files: [join(folder, "Me.coinleak")], failed: [] });
    expect(rowsIn(join(folder, "Me.coinleak"))).toEqual(["rent"]);
  });

  it("moves each profile but the Demo, the open one first, then by last use, once", () => {
    database("coinleak.db", "mine", new Date(2026, 0, 1));
    database("profile-p2.db", "work", new Date(2026, 2, 1));
    database("profile-p3.db", "trip", new Date(2026, 1, 1));
    database("demo.db", "made up");
    list(
      "p3",
      profile("me", "Me", "coinleak.db"),
      profile("demo", "Demo", "demo.db", true),
      profile("p2", "Work", "profile-p2.db"),
      profile("p3", "Trip", "profile-p3.db"),
    );
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "Work.coinleak"), "someone's own file");
    const before = readFileSync(join(dataDir, "coinleak.db"));

    const result = moveProfiles(dataDir, folder);
    expect(result).toEqual({
      files: [join(folder, "Trip.coinleak"), join(folder, "Work (2).coinleak"), join(folder, "Me.coinleak")],
      failed: [],
    });
    expect(rowsIn(join(folder, "Work (2).coinleak"))).toEqual(["work"]);
    expect(readFileSync(join(folder, "Work.coinleak"), "utf8")).toBe("someone's own file");
    // The old data stays as it was.
    expect(readFileSync(join(dataDir, "coinleak.db")).equals(before)).toBe(true);
    expect(readdirSync(dataDir)).toContain("profiles.json");

    expect(moveProfiles(dataDir, folder)).toBeNull();
    expect(readdirSync(folder)).toHaveLength(4);
  });

  it("names a profile that fails and tries only that one next time", () => {
    database("coinleak.db", "mine");
    writeFileSync(join(dataDir, "profile-p2.db"), "damaged");
    list("me", profile("me", "Me", "coinleak.db"), profile("p2", "Work", "profile-p2.db"));

    expect(moveProfiles(dataDir, folder)).toEqual({ files: [join(folder, "Me.coinleak")], failed: ["Work"] });
    expect(readdirSync(folder)).toEqual(["Me.coinleak"]);

    rmSync(join(dataDir, "profile-p2.db"));
    database("profile-p2.db", "work");
    expect(moveProfiles(dataDir, folder)).toEqual({ files: [join(folder, "Work.coinleak")], failed: [] });
  });

  it("says when the profile list cannot be read, and leaves it", () => {
    writeFileSync(join(dataDir, "profiles.json"), "{ not json");
    expect(moveProfiles(dataDir, folder)).toEqual({ files: [], failed: ["profiles.json"] });
    expect(readFileSync(join(dataDir, "profiles.json"), "utf8")).toBe("{ not json");
  });

  it("refuses a list that points outside the data folder", () => {
    list("me", profile("me", "Me", "../elsewhere.db"));
    expect(moveProfiles(dataDir, folder)?.failed).toEqual(["profiles.json"]);
  });

  it("turns profile names into file names", () => {
    expect(fileName('Home/Work: "A"*')).toBe("Home Work A");
    expect(fileName("..hidden.")).toBe("hidden");
    expect(fileName("///")).toBe("CoinLeak");
    expect(fileName("con")).toBe("CoinLeak con");
    expect(fileName("דנה")).toBe("דנה");
  });
});
