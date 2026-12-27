// The file channels in main (spec 56) and CSV export (spec 39), with real
// files in a temp data folder and fake dialogs. The window never sends a
// path, and no log line holds one.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkBackup, openDatabase, trimRestored, writeBackup } from "@core/db";
import { ingest } from "@core/ledger";
import { bank, NOW, txn } from "@core/testing/ledger";
import type { Args, Channel, Res } from "@shared/ipc";
import { defaultName, electronDialogs, fileHandlers, type FileDialogs } from "./backup";
import { createDocuments, type Documents } from "./documents";
import { forgetSaved, showSaved } from "./saved-file";

const electron = vi.hoisted(() => ({
  showSaveDialog: vi.fn(),
  showOpenDialog: vi.fn(),
}));
vi.mock("electron", () => ({
  app: { getPath: () => "/home/someone/Documents" },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: { showSaveDialog: electron.showSaveDialog, showOpenDialog: electron.showOpenDialog },
}));
// The real trimming, which one test makes fail.
vi.mock("@core/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("@core/db")>();
  return { ...real, trimRestored: vi.fn(real.trimRestored) };
});

/** Everything ticked, as the dialog opens. */
const ALL = { transactions: true, categories: true, rules: true };

let root: string;
let dataDir: string;
let outside: string;
let documents: Documents;
let syncing = false;
/** What the fake dialogs answer: a path, or null for Cancel. */
let chosen: string | null = null;
let toOpen: string | null = null;
const dialogs = {
  save: vi.fn(() => Promise.resolve(chosen)),
  openFile: vi.fn(() => Promise.resolve(toOpen)),
} satisfies FileDialogs;
const reveal = vi.fn();

/** A file made on "another computer": its own database with these rows. */
function otherFile(name: string, ...rows: string[]): string {
  const other = openDatabase(join(mkdtempSync(join(root, "laptop-")), "coinleak.db"));
  ingest(other, [bank(rows.map((description, i) => txn({ date: `2026-02-0${i + 1}`, amount: -1200 - i, description })))], {
    now: NOW,
  });
  const path = join(outside, `${name}.coinleak`);
  writeBackup(other, path);
  other.close();
  return path;
}

/** The file channels, as the window calls them. */
function setup() {
  documents = createDocuments({
    dataDir,
    now: () => NOW,
    isSyncing: () => syncing,
    onReplaced: () => undefined,
    onState: () => undefined,
  });
  const handlers = fileHandlers({
    dataDir,
    dialogs,
    documents,
    isSyncing: () => syncing,
    now: () => NOW,
    revealFile: reveal,
  });
  return async <C extends keyof typeof handlers & Channel>(channel: C, args: Args<C>): Promise<Res<C>> =>
    await (handlers[channel] as (a: Args<C>) => Res<C> | Promise<Res<C>>)(args);
}

const descriptions = () =>
  (documents.getDb().prepare("SELECT description FROM transactions ORDER BY date").all() as { description: string }[]).map(
    (r) => r.description,
  );

const code = async (p: unknown): Promise<string | undefined> => {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
};

beforeEach(() => {
  // The long form of the path: Windows temp folders may use a short name like RUNNER~1.
  root = realpathSync.native(mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-main-files-")));
  dataDir = join(root, "data");
  outside = join(root, "Documents");
  mkdirSync(outside);
  syncing = false;
  chosen = null;
  toOpen = null;
  vi.clearAllMocks();
});
afterEach(() => {
  documents?.close();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

describe("Open", () => {
  it("opens the chosen file; a cancelled dialog does nothing", async () => {
    const ask = setup();
    expect(await ask("file:open", undefined)).toBeNull();
    expect((await ask("file:state", undefined)).open).toBeNull();

    toOpen = otherFile("Home", "rent");
    await ask("file:open", undefined);
    expect((await ask("file:state", undefined)).open?.name).toBe("Home");
    expect(descriptions()).toEqual(["rent"]);
  });

  it("is refused while a sync runs, before any dialog opens", async () => {
    const ask = setup();
    syncing = true;
    expect(await code(ask("file:open", undefined))).toBe("SYNC_IN_PROGRESS");
    expect(await code(ask("file:chooseNew", undefined))).toBe("SYNC_IN_PROGRESS");
    expect(dialogs.openFile).not.toHaveBeenCalled();
    expect(dialogs.save).not.toHaveBeenCalled();
  });

  it("refuses a bad place in the recent list", async () => {
    const ask = setup();
    for (const args of [{ index: 0 }, { index: -1 }, { index: 1.5 }, { index: "0" }, undefined, {}]) {
      expect(await code(ask("file:openRecent", args as never))).toBe("BAD_REQUEST");
      expect(await code(ask("file:removeRecent", args as never))).toBe("BAD_REQUEST");
    }
  });

  it("shows the open file in the file manager, and nothing on the demo", async () => {
    const ask = setup();
    expect(await code(ask("file:showInFolder", undefined))).toBe("BAD_REQUEST");
    await ask("file:tryDemo", undefined);
    expect(await code(ask("file:showInFolder", undefined))).toBe("BAD_REQUEST");
    toOpen = otherFile("Home", "rent");
    await ask("file:open", undefined);
    await ask("file:showInFolder", undefined);
    expect(reveal).toHaveBeenCalledExactlyOnceWith(toOpen);
  });
});

describe("Start new", () => {
  it("asks where first, then writes and opens the file", async () => {
    const ask = setup();
    expect(await code(ask("file:startNew", { from: "empty" }))).toBe("BAD_REQUEST");
    expect(await ask("file:chooseNew", undefined)).toBeNull();
    expect(await code(ask("file:startNew", { from: "empty" }))).toBe("BAD_REQUEST");

    chosen = join(outside, "Fresh.coinleak");
    expect(await ask("file:chooseNew", undefined)).toEqual({ name: "Fresh" });
    expect(dialogs.save).toHaveBeenCalledWith("file", "My_Expenses.coinleak");
    expect(await ask("file:startNew", { from: "empty" })).toBe(true);
    expect(() => checkBackup(join(outside, "Fresh.coinleak"))).not.toThrow();
    expect(documents.path()).toBe(chosen);
  });

  it("from another file, takes over what was chosen; a cancelled dialog keeps the choice", async () => {
    const ask = setup();
    chosen = join(outside, "Fresh.coinleak");
    await ask("file:chooseNew", undefined);
    expect(await ask("file:startNew", { from: "file", keep: ALL })).toBe(false);
    expect(readdirSync(outside)).toEqual([]);

    toOpen = otherFile("Old", "rent", "coffee");
    const source = readFileSync(toOpen);
    expect(await ask("file:startNew", { from: "file", keep: ALL })).toBe(true);
    expect(descriptions()).toEqual(["rent", "coffee"]);
    expect(readFileSync(toOpen).equals(source)).toBe(true);
    expect(documents.state().notices).toEqual([
      { kind: "created", brought: { transactions: 2, rules: 0, categories: true, uncategorized: null } },
    ]);
  });

  it("refuses a choice it does not know, before any dialog", async () => {
    const ask = setup();
    chosen = join(outside, "Fresh.coinleak");
    await ask("file:chooseNew", undefined);
    const bad = [
      undefined,
      null,
      {},
      { from: "other" },
      { from: "file" },
      { from: "file", keep: { transactions: 1, categories: true, rules: true } },
      { from: "file", keep: { transactions: false, categories: false, rules: false } },
      { from: "file", keep: { transactions: true, categories: false, rules: true } },
    ];
    for (const args of bad) expect(await code(ask("file:startNew", args as never))).toBe("BAD_REQUEST");
    expect(dialogs.openFile).not.toHaveBeenCalled();
  });

  it.each([
    ["a file that is not ours", "BACKUP_NOT_COINLEAK", () => writeFileSync(join(outside, "bad.coinleak"), "nope")],
    ["trimming that fails", "UNKNOWN", () => {
      otherFile("bad", "x");
      vi.mocked(trimRestored).mockImplementationOnce(() => {
        throw new Error("broken");
      });
    }],
  ])("leaves nothing behind for %s", async (_what, expected, prepare) => {
    const ask = setup();
    await ask("file:tryDemo", undefined);
    prepare();
    toOpen = join(outside, "bad.coinleak");
    chosen = join(outside, "Fresh.coinleak");
    await ask("file:chooseNew", undefined);
    expect((await code(ask("file:startNew", { from: "file", keep: ALL }))) ?? "UNKNOWN").toBe(expected);
    expect(readdirSync(outside)).toEqual(["bad.coinleak"]);
    expect(readdirSync(join(dataDir, "working")).filter((f) => f.startsWith("temp-"))).toEqual([]);
    expect(documents.isDemo()).toBe(true);
  });
});

describe("Save a copy", () => {
  it("writes the open file's rows to the chosen place and answers with its name only", async () => {
    const ask = setup();
    toOpen = otherFile("Home", "rent", "coffee");
    await ask("file:open", undefined);
    chosen = join(outside, "b.coinleak");
    expect(await ask("file:saveCopy", undefined)).toEqual({ fileName: "b.coinleak", transactions: 2 });
    expect(dialogs.save).toHaveBeenCalledWith("file", "Home copy 31-03-2026.coinleak");
    expect(() => checkBackup(join(outside, "b.coinleak"))).not.toThrow();
    expect(documents.path()).toBe(toOpen);

    chosen = null;
    expect(await ask("file:saveCopy", undefined)).toBeNull();
    expect(await ask("backup:exportCsv", undefined)).toBeNull();
  });

  it("opens the copy saved last when asked, not a CSV saved after it, and nothing before a save or during a sync", async () => {
    const ask = setup();
    toOpen = otherFile("Home", "rent", "coffee");
    await ask("file:open", undefined);
    expect(await code(ask("file:openCopy", undefined))).toBe("BAD_REQUEST");
    chosen = join(outside, "b.coinleak");
    await ask("file:saveCopy", undefined);
    chosen = join(outside, "t.csv");
    await ask("backup:exportCsv", undefined);
    syncing = true;
    expect(await code(ask("file:openCopy", undefined))).toBe("SYNC_IN_PROGRESS");
    expect(documents.path()).toBe(toOpen);
    syncing = false;
    expect(await ask("file:openCopy", undefined)).toBeNull();
    expect(documents.path()).toBe(join(outside, "b.coinleak"));
  });

  it("never saves into the data folder, where it could replace a working copy", async () => {
    const ask = setup();
    await ask("file:tryDemo", undefined);
    for (const path of [join(dataDir, "x.db"), join(dataDir, "working", "demo.db")]) {
      chosen = path;
      expect(await code(ask("file:saveCopy", undefined))).toBe("FILE_NOT_SAVED");
      expect(await code(ask("backup:exportCsv", undefined))).toBe("FILE_NOT_SAVED");
      expect(await code(ask("file:chooseNew", undefined))).toBe("FILE_NOT_SAVED");
    }
  });
});

describe("Export transactions (CSV)", () => {
  it("writes the CSV with a BOM where the user chose", async () => {
    const ask = setup();
    toOpen = otherFile("Home", "חנות", "Cafe");
    await ask("file:open", undefined);
    chosen = join(outside, "t.csv");
    expect(await ask("backup:exportCsv", undefined)).toEqual({ fileName: "t.csv", transactions: 2 });
    expect(dialogs.save).toHaveBeenCalledWith("csv", "CoinLeak transactions Home 2026-03-31.csv");
    const bytes = readFileSync(join(outside, "t.csv"));
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.toString("utf8")).toContain("חנות");
  });
});

describe("Show in folder", () => {
  it("shows the file saved last, and nothing before a save or after a cancel or refusal", async () => {
    const ask = setup();
    await ask("file:tryDemo", undefined);
    forgetSaved();
    expect(() => showSaved(reveal)).toThrow();
    chosen = join(outside, "b.coinleak");
    await ask("file:saveCopy", undefined);
    chosen = join(outside, "t.csv");
    await ask("backup:exportCsv", undefined);
    chosen = null;
    await ask("backup:exportCsv", undefined);
    chosen = join(dataDir, "coinleak.db");
    await code(ask("file:saveCopy", undefined));
    expect(showSaved(reveal)).toBeNull();
    expect(reveal).toHaveBeenCalledExactlyOnceWith(join(outside, "t.csv"));
  });
});

describe("logs", () => {
  it("never hold a path or a file name", async () => {
    const lines: string[] = [];
    for (const level of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(" ")));
    }
    const ask = setup();
    toOpen = otherFile("secret-home", "secret-row");
    await ask("file:open", undefined);
    chosen = join(outside, "secret-copy.coinleak");
    await ask("file:saveCopy", undefined);
    chosen = join(outside, "secret-name.csv");
    await ask("backup:exportCsv", undefined);
    writeFileSync(join(outside, "secret-bad.coinleak"), "nope");
    toOpen = join(outside, "secret-bad.coinleak");
    await code(ask("file:open", undefined));

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toContain(root);
      expect(line).not.toContain("secret");
    }
  });
});

describe("dialogs", () => {
  it("start in Documents, and add the extension Linux leaves off", async () => {
    electron.showSaveDialog.mockResolvedValue({ canceled: false, filePath: "/home/someone/Documents/my money" });
    expect(await electronDialogs.save("file", "My money.coinleak")).toBe("/home/someone/Documents/my money.coinleak");
    expect(electron.showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: join("/home/someone/Documents", "My money.coinleak") }),
    );
    electron.showSaveDialog.mockResolvedValue({ canceled: false, filePath: "/home/someone/t.csv" });
    expect(await electronDialogs.save("csv", "x.csv")).toBe("/home/someone/t.csv");
    electron.showSaveDialog.mockResolvedValue({ canceled: true, filePath: "" });
    expect(await electronDialogs.save("csv", "x.csv")).toBeNull();
    electron.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    expect(await electronDialogs.openFile()).toBeNull();
  });

  it("suggest a file name without characters a file system refuses", () => {
    expect(defaultName("CoinLeak transactions", 'Home/Work: "A"*', "2026-11-25", "csv")).toBe(
      "CoinLeak transactions Home Work A 2026-11-25.csv",
    );
    expect(defaultName("CoinLeak transactions", "  ", "2026-11-25", "csv")).toBe("CoinLeak transactions 2026-11-25.csv");
  });
});
