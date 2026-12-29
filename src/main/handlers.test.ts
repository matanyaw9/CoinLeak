// The channels with real CoinLeak files in a temp folder (spec 56): sync waits
// for a choice and is saved back once, the demo never syncs, and delete all
// data leaves the files elsewhere.

import { mkdirSync, mkdtempSync, realpathSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase, writeBackup } from "@core/db";
import { ingest } from "@core/ledger";
import { bank, NOW, txn } from "@core/testing/ledger";
import type { Args, Channel, Res } from "@shared/ipc";
import { createDocuments, type Documents } from "./documents";
import { createHandlers } from "./handlers";
import type { SyncService } from "./sync-service";

let root: string;
let dir: string;
let folder: string;
let documents: Documents;
let syncing = false;
const reloadWindow = vi.fn();
const clearWindowStorage = vi.fn(() => Promise.resolve());
const sync: SyncService = {
  start: vi.fn(() => Promise.reject(new Error("no bank in tests"))),
  cancel: () => undefined,
  isRunning: () => syncing,
};

/** A CoinLeak file with one row. */
function makeFile(name: string, description = "חנות"): string {
  const db = openDatabase(join(mkdtempSync(join(root, "other-")), "coinleak.db"));
  ingest(db, [bank([txn({ date: "2026-03-02", amount: -5000, description })])], { now: NOW });
  const path = join(folder, `${name}.coinleak`);
  writeBackup(db, path);
  db.close();
  return path;
}

/** Opens a file (or nothing) and returns a way to call any channel, as the window would. */
function setup(file: string | null = makeFile("Home")) {
  documents = createDocuments({
    dataDir: dir,
    now: () => NOW,
    isSyncing: () => syncing,
    onReplaced: () => undefined,
    onState: () => undefined,
  });
  if (file) documents.open(file);
  const handlers = createHandlers({
    version: "1",
    dataDir: dir,
    dev: true,
    sync,
    documents,
    reloadWindow,
    clearWindowStorage,
    now: () => NOW,
  });
  return async <C extends Channel>(channel: C, args: Args<C>): Promise<Res<C>> => await handlers[channel](args);
}

const code = async (p: Promise<unknown>): Promise<string | undefined> => {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
};

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-handlers-")));
  dir = join(root, "data");
  folder = join(root, "Sync");
  mkdirSync(folder);
  syncing = false;
  vi.clearAllMocks();
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  documents.close();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

describe("the open file", () => {
  it("answers the ledger channels, and nothing is open on the start screen", async () => {
    const ask = setup(null);
    expect(await code(ask("transactions:list", {}))).toBe("DATABASE");
    await ask("file:tryDemo", undefined);
    expect((await ask("transactions:list", {})).rows.length).toBeGreaterThan(100);
  });

  it("the demo comes filled and main refuses to sync it", async () => {
    const ask = setup(null);
    await ask("file:tryDemo", undefined);
    expect(await code(ask("sync:start", { provider: "discount" }))).toBe("BAD_REQUEST");
    expect(await code(ask("sync:check", undefined))).toBe("BAD_REQUEST");
    expect(sync.start).not.toHaveBeenCalled();
  });

  it("refuses to sync a file that waits for a choice", async () => {
    const path = makeFile("Home");
    const ask = setup(path);
    await ask("settings:set", { key: "syncFrom", value: "2026-01-01" });
    makeFile("Home", "from the laptop");
    utimesSync(path, new Date(2030, 0, 1), new Date(2030, 0, 1));

    expect(await code(ask("sync:start", { provider: "discount" }))).toBe("FILE_CONFLICT");
    expect(sync.start).not.toHaveBeenCalled();
    expect((await ask("file:state", undefined)).open?.conflict).toBe(true);
    await ask("file:resolveConflict", { use: "mine" });
    expect((await ask("file:state", undefined)).open?.conflict).toBe(false);
    expect(await code(ask("file:resolveConflict", { use: "both" as never }))).toBe("BAD_REQUEST");
  });

  it("does not sync into a file it just took from another computer", async () => {
    const path = makeFile("Home");
    const ask = setup(path);
    makeFile("Home", "from the laptop");
    utimesSync(path, new Date(2030, 0, 1), new Date(2030, 0, 1));
    expect(await code(ask("sync:start", { provider: "discount" }))).toBe("FILE_UPDATED");
    expect(sync.start).not.toHaveBeenCalled();
    expect((await ask("transactions:list", {})).rows.map((r) => r.description)).toEqual(["from the laptop"]);
  });

  it("sync:check finds another computer's version before Sync all opens any bank (spec 63)", async () => {
    const path = makeFile("Home");
    const ask = setup(path);
    expect(await ask("sync:check", undefined)).toBeNull();
    makeFile("Home", "from the laptop");
    utimesSync(path, new Date(2030, 0, 1), new Date(2030, 0, 1));
    expect(await code(ask("sync:check", undefined))).toBe("FILE_UPDATED");
    expect(await ask("sync:check", undefined)).toBeNull();
    expect(sync.start).not.toHaveBeenCalled();
  });

  it("saves back once when a sync ends, also one that failed", async () => {
    const path = makeFile("Home");
    const ask = setup(path);
    const before = statSync(path).mtimeMs;
    vi.mocked(sync.start).mockImplementationOnce(async () => {
      ingest(documents.getDb(), [bank([txn({ date: "2026-03-05", amount: -700, description: "קפה" })])], { now: NOW });
      throw new Error("the bank closed the page");
    });
    await code(ask("sync:start", { provider: "discount" }));
    expect(statSync(path).mtimeMs).not.toBe(before);
    expect((await ask("file:state", undefined)).open?.save).toBe("saved");
  });
});

describe("delete all data (spec 23, 56)", () => {
  it("empties the data folder, the logs too, leaves the files elsewhere and reloads", async () => {
    const ask = setup();
    for (const name of ["coinleak.log", "coinleak.1.log", "not-ours.txt"]) writeFileSync(join(dir, name), "x");
    await ask("data:wipeAll", undefined);
    expect(readdirSync(dir)).toEqual(["not-ours.txt"]);
    expect(readdirSync(folder)).toEqual(["Home.coinleak"]);
    expect(clearWindowStorage).toHaveBeenCalledTimes(1);
    expect(reloadWindow).toHaveBeenCalledTimes(1);
    expect(await ask("file:state", undefined)).toEqual({ open: null, recent: [], oldProfiles: [], notices: [] });
  });

  it("is refused while a sync runs and keeps the data", async () => {
    const ask = setup();
    syncing = true;
    expect(await code(ask("data:wipeAll", undefined))).toBe("SYNC_IN_PROGRESS");
    expect((await ask("transactions:list", {})).rows).toHaveLength(1);
    expect(clearWindowStorage).not.toHaveBeenCalled();
  });
});

describe("sync range (spec 23)", () => {
  it("lists each provider's first day, following the saved syncFrom", async () => {
    const ask = setup(null);
    documents.startNew(join(folder, "Empty.coinleak"), { from: "empty" });
    const discount = async () => (await ask("sync:ranges", undefined)).find((r) => r.provider === "discount");
    expect(await discount()).toMatchObject({ limitMonths: 12, from: "2025-04-02" });
    await ask("settings:set", { key: "syncFrom", value: "2025-09-01" });
    expect((await discount())?.from).toBe("2025-09-01");
    expect(await code(ask("settings:set", { key: "syncFrom", value: "1999-01-01" }))).toBe("BAD_REQUEST");
    // The budget total only goes through budgets:setTotal (wave 15 review).
    expect(await code(ask("settings:set", { key: "budgetTotal", value: 100 }))).toBe("BAD_REQUEST");
  });
});

describe("saved or overspent (spec 30)", () => {
  it("answers per month and rejects bad ranges like the other summary channels", async () => {
    const ask = setup(null);
    documents.startNew(join(folder, "Empty.coinleak"), { from: "empty" });
    ingest(documents.getDb(), [bank([txn({ date: "2026-03-02", amount: -5000, description: "חנות" })])], { now: NOW });
    expect(await ask("summary:monthlyNet", { from: "2026-03-01", to: "2026-03-31" })).toEqual({ months: [
      { month: "2026-03", income: 0, spending: 5000, transfers: 0, net: -5000, partial: true },
    ], average: null });
    const bad = [
      { from: "2026-03-31", to: "2026-03-01" },
      { from: "2026-03", to: "2026-03-31" },
      { from: "1900-01-01", to: "2026-03-31" },
    ];
    for (const range of bad) {
      expect(await code(ask("summary:monthlyNet", range))).toBe("BAD_REQUEST");
      expect(await code(ask("summary:periodTrend", range))).toBe("BAD_REQUEST");
    }
  });
});

describe("saving the data from before (spec 57)", () => {
  /** The start screen over an old `coinleak.db`, with a Save dialog that answers `answer`. */
  function start(answer: string | null) {
    mkdirSync(dir);
    openDatabase(join(dir, "coinleak.db")).close();
    setup(null);
    const save = vi.fn(() => Promise.resolve(answer));
    const handlers = createHandlers({
      version: "1",
      dataDir: dir,
      dev: true,
      sync,
      documents,
      reloadWindow,
      clearWindowStorage,
      now: () => NOW,
      dialogs: { save, openFile: () => Promise.resolve(null) },
    });
    return { save, run: async (id: string) => await handlers["file:saveOldProfile"]({ id }) };
  }

  it("asks where (the first profile, \"Me\", is offered as My_Expenses), writes there and opens it", async () => {
    const target = join(folder, "Household.coinleak");
    const { save, run } = start(target);
    expect(await run("me")).toEqual({ fileName: "Household.coinleak", transactions: 0 });
    expect(save).toHaveBeenCalledWith("file", "My_Expenses.coinleak", "Save your data as a CoinLeak file");
    expect(documents.path()).toBe(target);
    expect(documents.state().oldProfiles).toEqual([]);
  });

  it("changes nothing on Cancel", async () => {
    const { run } = start(null);
    expect(await run("me")).toBeNull();
    expect(readdirSync(folder)).toEqual([]);
    expect(documents.state().oldProfiles.map((p) => p.id)).toEqual(["me"]);
    expect(documents.state().open).toBeNull();
  });

  it("refuses an unknown profile without asking, a running sync, and the data folder", async () => {
    const { save, run } = start(join(dir, "Me.coinleak"));
    expect(await code(run("nobody"))).toBe("BAD_REQUEST");
    syncing = true;
    expect(await code(run("me"))).toBe("SYNC_IN_PROGRESS");
    expect(save).not.toHaveBeenCalled();
    syncing = false;
    expect(await code(run("me"))).toBe("FILE_NOT_SAVED");
    expect(documents.state().oldProfiles.map((p) => p.id)).toEqual(["me"]);
  });
});

describe("a bank's own file (spec 72)", () => {
  it("imports through the channels and logs counts and the layout, never a cell", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    const ask = setup();
    const file = { name: "PRIVATE-NAME.csv", bytes: Buffer.from("Date,PRIVATE-COLUMN,Amount\n05/03/2026,PRIVATE-SHOP,-12.34\n99/99/2026,x,1\n") };
    const read = await ask("import:read", file);
    if (read.kind !== "table") throw new Error("not a table");
    const account = { name: "PRIVATE-ACCOUNT", kind: "bank", provider: "other", number: "5550001" } as const;
    const input = { ...file, account, mapping: { ...read.guess, columns: ["date", "description", "amount"] as const } };
    const preview = await ask("import:preview", { ...input, mapping: { ...input.mapping, columns: [...input.mapping.columns] } });
    expect(preview).toMatchObject({ added: 1, unreadable: 1 });
    const done = await ask("import:run", { ...input, mapping: { ...input.mapping, columns: [...input.mapping.columns] } });
    expect(done).not.toHaveProperty("layout");

    const logged = lines.filter((l) => l.includes(" import file "));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatch(/ import file rows=2 added=1 skipped=0 unreadable=1 layout=[0-9a-f]{8}$/);
    expect(lines.join("\n")).not.toMatch(/PRIVATE|12\.34|1234|5550001/);

    expect(await ask("import:undo", { undoId: done.undoId })).toEqual({ removed: 1 });
  });
});
