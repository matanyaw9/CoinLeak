// The open file (spec 56) with real databases in temp folders: opening works
// on a copy, saving back writes a whole file, a change from another computer
// reloads or asks, and the recent list.

import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkBackup, openDatabase, writeBackup } from "@core/db";
import { ingest } from "@core/ledger";
import { bank, card, NOW, txn } from "@core/testing/ledger";
import { createDocuments, fileFromArgs, freeName, RECENT_MAX, type Documents } from "./documents";

let root: string;
let dataDir: string;
/** Stands for the folder a sync tool keeps in step. */
let folder: string;
let clock: number;
let syncing: boolean;
const onReplaced = vi.fn();
const onState = vi.fn();
const lines: string[] = [];
const open: Documents[] = [];

/** One "run of the app" on the same data folder. */
function app(): Documents {
  const docs = createDocuments({ dataDir, now: () => new Date(clock), isSyncing: () => syncing, onReplaced, onState });
  open.push(docs);
  return docs;
}

let day = 0;
/** Adds one row to whatever database. */
function addRow(db: ReturnType<typeof openDatabase>, description: string): void {
  day++;
  const date = `2026-03-${String((day % 27) + 1).padStart(2, "0")}`;
  ingest(db, [bank([txn({ date, amount: -1000 - day, description })])], { now: NOW });
}

/** A file as another computer writes it: whole, with these rows. */
function writeFile(name: string, ...rows: string[]): string {
  const source = openDatabase(join(mkdtempSync(join(root, "other-")), "coinleak.db"));
  for (const row of rows) addRow(source, row);
  const path = join(folder, `${name}.coinleak`);
  writeBackup(source, path);
  source.close();
  // Sync tools keep the other computer's time, so make sure it differs.
  const later = new Date(Date.now() + ++day * 1000);
  utimesSync(path, later, later);
  return path;
}

const rowsOf = (db: ReturnType<typeof openDatabase>) =>
  (db.prepare("SELECT description FROM transactions ORDER BY description").all() as { description: string }[]).map(
    (r) => r.description,
  );

function rowsIn(path: string): string[] {
  const copy = join(mkdtempSync(join(root, "read-")), "copy.db");
  copyFileSync(path, copy);
  const db = new DatabaseSync(copy);
  try {
    return rowsOf(db);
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

/** Changes go quiet for long enough, and the timer runs. */
function wait(docs: Documents, ms = 2500): void {
  docs.tick();
  clock += ms;
  docs.tick();
}

beforeEach(() => {
  // The long form of the path: Windows temp folders may use a short name like RUNNER~1.
  root = realpathSync.native(mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-documents-")));
  dataDir = join(root, "data");
  folder = join(root, "Sync");
  mkdirSync(folder);
  clock = NOW.getTime();
  syncing = false;
  day = 0;
  lines.length = 0;
  for (const level of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(" ")));
  }
  vi.clearAllMocks();
});
afterEach((context) => {
  for (const docs of open.splice(0)) docs.close();
  vi.restoreAllMocks();
  try {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  } catch {
    // Windows cannot delete a file that is still open: name the test and the file left behind.
    const left = (readdirSync(root, { recursive: true }) as string[]).join(", ");
    throw new Error(`a file stayed open after "${context.task.name}": ${left}`);
  }
});

describe("open", () => {
  it("works on a checked copy in the data folder, and only reads the file", () => {
    const path = writeFile("Home", "rent");
    const bytes = readFileSync(path);
    const docs = app();
    docs.open(path);

    expect(rowsOf(docs.getDb())).toEqual(["rent"]);
    expect(docs.state().open).toEqual({ name: "Home", demo: false, save: "saved", conflict: false });
    expect(docs.path()).toBe(path);
    expect(readdirSync(join(dataDir, "working")).filter((f) => f.endsWith(".json"))).toHaveLength(1);
    expect(readdirSync(join(dataDir, "working")).filter((f) => f.startsWith("temp-"))).toEqual([]);
    // Nothing appears beside the file, and it is not rewritten.
    wait(docs);
    docs.close();
    expect(readdirSync(folder)).toEqual(["Home.coinleak"]);
    expect(readFileSync(path).equals(bytes)).toBe(true);
    expect(onReplaced).toHaveBeenCalledTimes(1);
  });

  it("refuses a file that is not ours and keeps the open one", () => {
    const docs = app();
    docs.open(writeFile("Home", "rent"));
    const junk = join(folder, "notes.coinleak");
    writeFileSync(junk, "not a database");

    expect(code(() => docs.open(junk))).toBe("BACKUP_NOT_COINLEAK");
    expect(code(() => docs.open(join(folder, "nowhere.coinleak")))).toBe("FILE_NOT_READ");
    expect(docs.state().open?.name).toBe("Home");
    expect(rowsOf(docs.getDb())).toEqual(["rent"]);
    expect(docs.state().recent.map((f) => f.name)).toEqual(["Home"]);
    expect(readdirSync(join(dataDir, "working")).filter((f) => f.startsWith("temp-"))).toEqual([]);
  });

  it("is refused while a sync runs", () => {
    const docs = app();
    syncing = true;
    expect(code(() => docs.open(writeFile("Home", "rent")))).toBe("SYNC_IN_PROGRESS");
    expect(docs.state().open).toBeNull();
  });

  it("saves the file left behind before opening another", () => {
    const home = writeFile("Home", "rent");
    const docs = app();
    docs.open(home);
    addRow(docs.getDb(), "coffee");
    docs.open(writeFile("Work", "chairs"));
    expect(rowsIn(home)).toEqual(["coffee", "rent"]);
    expect(rowsOf(docs.getDb())).toEqual(["chairs"]);
  });

  it("takes the file again when it changed while CoinLeak was closed", () => {
    const home = writeFile("Home", "rent");
    const first = app();
    first.open(home);
    first.close();
    writeFile("Home", "rent", "from the laptop");

    const second = app();
    second.openAtStart(null);
    expect(rowsOf(second.getDb())).toEqual(["from the laptop", "rent"]);
    expect(second.state().open?.conflict).toBe(false);
  });
});

describe("save back", () => {
  it("writes a whole file about 2 seconds after the last change, and remembers it", () => {
    const path = writeFile("Home", "rent");
    const docs = app();
    docs.open(path);
    addRow(docs.getDb(), "coffee");

    wait(docs, 1000);
    expect(rowsIn(path)).toEqual(["rent"]);
    expect(docs.state().open?.save).toBe("unsaved");
    clock += 1500;
    docs.tick();
    expect(rowsIn(path)).toEqual(["coffee", "rent"]);
    expect(docs.state().open?.save).toBe("saved");
    expect(() => checkBackup(path)).not.toThrow();

    // Its own save is not mistaken for another computer's change.
    onReplaced.mockClear();
    clock += 60_000;
    docs.tick();
    expect(onReplaced).not.toHaveBeenCalled();
    expect(docs.state().open?.conflict).toBe(false);
  });

  it("waits for a sync to end, and always saves before quitting", () => {
    const path = writeFile("Home", "rent");
    const docs = app();
    docs.open(path);
    syncing = true;
    addRow(docs.getDb(), "from the bank");
    wait(docs, 10_000);
    expect(rowsIn(path)).toEqual(["rent"]);
    syncing = false;
    docs.close();
    expect(rowsIn(path)).toEqual(["from the bank", "rent"]);
  });

  it("says so when the folder is gone, and saves once it is back", () => {
    const path = writeFile("Home", "rent");
    const docs = app();
    docs.open(path);
    rmSync(folder, { recursive: true });
    addRow(docs.getDb(), "coffee");
    wait(docs);
    expect(docs.state().open?.save).toBe("failed");

    mkdirSync(folder);
    wait(docs, 11_000);
    expect(rowsIn(path)).toEqual(["coffee", "rent"]);
    expect(docs.state().open?.save).toBe("saved");
  });

  it("saves what a crashed run left unsaved", () => {
    const path = writeFile("Home", "rent");
    const crashed = app();
    crashed.open(path);
    addRow(crashed.getDb(), "coffee");
    crashed.tick();
    expect(rowsIn(path)).toEqual(["rent"]);
    open.splice(open.indexOf(crashed), 1);

    const next = app();
    next.openAtStart(null);
    expect(next.state().open).toMatchObject({ save: "unsaved", conflict: false });
    wait(next);
    expect(rowsIn(path)).toEqual(["coffee", "rent"]);
    // A real crash frees its files; Windows cannot delete the folder while this one is open.
    crashed.getDb().close();
  });
});

describe("changes from another computer", () => {
  it("reloads quietly when nothing here is unsaved, and says so", () => {
    const docs = app();
    docs.open(writeFile("Home", "rent"));
    writeFile("Home", "rent", "from the laptop");
    onReplaced.mockClear();

    clock += 31_000;
    docs.tick();
    expect(rowsOf(docs.getDb())).toEqual(["from the laptop", "rent"]);
    expect(onReplaced).toHaveBeenCalledTimes(1);
    expect(docs.state().notices).toEqual([{ kind: "updated" }]);
    docs.dismissNotice("updated");
    expect(docs.state().notices).toEqual([]);
  });

  it("does not reload for a new time on the same contents", () => {
    const path = writeFile("Home", "rent");
    const docs = app();
    docs.open(path);
    onReplaced.mockClear();
    utimesSync(path, new Date(2030, 0, 1), new Date(2030, 0, 1));
    docs.check();
    expect(onReplaced).not.toHaveBeenCalled();
    expect(docs.state().notices).toEqual([]);
  });

  it("leaves a half-synced file for later", () => {
    const path = writeFile("Home", "rent");
    const docs = app();
    docs.open(path);
    writeFileSync(path, readFileSync(path).subarray(0, 5000));
    docs.check();
    expect(rowsOf(docs.getDb())).toEqual(["rent"]);
    writeFile("Home", "rent", "from the laptop");
    docs.check();
    expect(rowsOf(docs.getDb())).toEqual(["from the laptop", "rent"]);
  });

  it("says once that the other computer has a newer CoinLeak, and keeps its own version", () => {
    const path = writeFile("Home", "rent");
    const docs = app();
    docs.open(path);
    const newer = new DatabaseSync(path);
    newer.exec("INSERT INTO schema_migrations (version, applied_at) VALUES (9999, '2027-01-01')");
    newer.close();
    utimesSync(path, new Date(2030, 0, 1), new Date(2030, 0, 1));
    expect(docs.check()).toBe(false);
    expect(docs.state().notices).toEqual([{ kind: "openFailed", code: "BACKUP_TOO_NEW" }]);
    docs.dismissNotice("openFailed");
    docs.check();
    expect(docs.state().notices).toEqual([]);
    expect(rowsOf(docs.getDb())).toEqual(["rent"]);
  });

  /** Both computers added a row. */
  function bothChanged(): { docs: Documents; path: string } {
    const path = writeFile("Home", "rent");
    const docs = app();
    docs.open(path);
    addRow(docs.getDb(), "mine");
    writeFile("Home", "rent", "theirs");
    docs.check();
    return { docs, path };
  }

  it("never overwrites the file when both changed", () => {
    const { docs, path } = bothChanged();
    expect(docs.hasConflict()).toBe(true);
    wait(docs, 60_000);
    docs.flush();
    docs.close();
    expect(rowsIn(path)).toEqual(["rent", "theirs"]);
  });

  it("finds the change when saving, before anything is written", () => {
    const path = writeFile("Home", "rent");
    const docs = app();
    docs.open(path);
    addRow(docs.getDb(), "mine");
    writeFile("Home", "rent", "theirs");
    wait(docs);
    expect(docs.hasConflict()).toBe(true);
    expect(rowsIn(path)).toEqual(["rent", "theirs"]);
  });

  it("use the other version: ours is kept as a copy next to the file", () => {
    const { docs, path } = bothChanged();
    onReplaced.mockClear();
    docs.resolve("theirs");

    const at = new Date(clock);
    const two = (n: number) => String(n).padStart(2, "0");
    const name = `Home (this computer, ${two(at.getDate())}-${two(at.getMonth() + 1)}-${at.getFullYear()} ${two(at.getHours())}-${two(at.getMinutes())}).coinleak`;
    expect(readdirSync(folder).sort()).toEqual([name, "Home.coinleak"]);
    expect(rowsIn(join(folder, name))).toEqual(["mine", "rent"]);
    expect(rowsIn(path)).toEqual(["rent", "theirs"]);
    expect(rowsOf(docs.getDb())).toEqual(["rent", "theirs"]);
    expect(docs.hasConflict()).toBe(false);
    expect(docs.state().notices).toEqual([{ kind: "keptCopy", name }]);
    expect(onReplaced).toHaveBeenCalledTimes(1);
  });

  it("keep this version: overwrites the file", () => {
    const { docs, path } = bothChanged();
    docs.resolve("mine");
    expect(rowsIn(path)).toEqual(["mine", "rent"]);
    expect(docs.state().open).toMatchObject({ save: "saved", conflict: false });
    expect(readdirSync(folder)).toEqual(["Home.coinleak"]);
  });

  it("keeps the question, and this computer's rows, over a restart", () => {
    const { docs, path } = bothChanged();
    docs.close();
    const next = app();
    next.openAtStart(null);
    expect(next.hasConflict()).toBe(true);
    expect(rowsOf(next.getDb())).toEqual(["mine", "rent"]);
    expect(rowsIn(path)).toEqual(["rent", "theirs"]);
  });

  it("answering with no conflict is refused", () => {
    const docs = app();
    docs.open(writeFile("Home", "rent"));
    expect(code(() => docs.resolve("mine"))).toBe("BAD_REQUEST");
  });
});

describe("demo and new files", () => {
  it("the demo has no file until a copy is saved", () => {
    const docs = app();
    docs.openDemo();
    expect(docs.state().open).toEqual({ name: "", demo: true, save: "saved", conflict: false });
    expect(docs.path()).toBeNull();
    expect(docs.state().recent).toEqual([]);
    addRow(docs.getDb(), "mine");
    wait(docs);
    expect(readdirSync(folder)).toEqual([]);

    docs.saveCopy(join(folder, "Kept.coinleak"));
    expect(rowsIn(join(folder, "Kept.coinleak"))).toContain("mine");
    expect(docs.isDemo()).toBe(true);
    expect(docs.state().recent.map((f) => f.name)).toEqual(["Kept"]);
  });

  it("save a copy leaves the open file in use, and never writes over it", () => {
    const path = writeFile("Home", "rent");
    const docs = app();
    docs.open(path);
    docs.saveCopy(join(folder, "Spare.coinleak"));
    expect(docs.path()).toBe(path);
    expect(code(() => docs.saveCopy(path))).toBe("FILE_NOT_SAVED");
  });

  it("starts a new file: empty, demo data, or from another file", () => {
    const docs = app();
    docs.startNew(join(folder, "Empty.coinleak"), { from: "empty" });
    expect(rowsOf(docs.getDb())).toEqual([]);
    expect(docs.state().open?.name).toBe("Empty");

    docs.startNew(join(folder, "Play.coinleak"), { from: "demo" });
    expect(rowsOf(docs.getDb()).length).toBeGreaterThan(100);
    expect(docs.isDemo()).toBe(false);

    const source = writeFile("Old", "rent", "coffee");
    docs.startNew(join(folder, "Copy.coinleak"), {
      from: "file",
      source,
      keep: { transactions: false, categories: true, rules: true },
    });
    expect(rowsOf(docs.getDb())).toEqual([]);
    expect(rowsIn(source)).toEqual(["coffee", "rent"]);
    expect(docs.state().notices).toEqual([
      { kind: "created", brought: { transactions: null, rules: 0, categories: true, uncategorized: null } },
    ]);
  });

  it("starting a new file over the open one starts it empty", () => {
    const path = writeFile("Home", "rent");
    const docs = app();
    docs.open(path);
    addRow(docs.getDb(), "coffee");
    docs.startNew(path, { from: "empty" });
    expect(rowsOf(docs.getDb())).toEqual([]);
    expect(rowsIn(path)).toEqual([]);
  });
});

describe("recent files", () => {
  it("lists the most recent first, up to the cap, and marks missing ones", () => {
    const docs = app();
    const paths = Array.from({ length: RECENT_MAX + 2 }, (_, i) => writeFile(`f${i}`, `row ${i}`));
    for (const path of paths) docs.open(path);
    docs.open(paths[5] as string);

    const names = docs.state().recent.map((f) => f.name);
    expect(names).toHaveLength(RECENT_MAX);
    expect(names.slice(0, 3)).toEqual(["f5", "f11", "f10"]);
    expect(docs.state().recent[0]).toMatchObject({ folder, missing: false });
    // A file no longer listed leaves no working copy behind.
    expect(readdirSync(join(dataDir, "working")).filter((f) => f.endsWith(".db"))).toHaveLength(RECENT_MAX);

    rmSync(paths[11] as string);
    expect(docs.state().recent[1]).toMatchObject({ name: "f11", missing: true });
    docs.removeRecent(1);
    expect(docs.state().recent.map((f) => f.name)).not.toContain("f11");
    expect(code(() => docs.removeRecent(99))).toBe("BAD_REQUEST");
    expect(code(() => docs.openRecent(99))).toBe("BAD_REQUEST");
    docs.openRecent(1);
    expect(docs.state().open?.name).toBe("f10");
  });

  it("opens the most recent one that still opens, or the start screen", () => {
    const first = app();
    const kept = writeFile("Kept", "rent");
    const newer = writeFile("Gone", "x");
    const broken = writeFile("Broken", "y");
    first.open(kept);
    first.open(newer);
    first.open(broken);
    first.close();
    writeFileSync(broken, "junk");
    rmSync(newer);

    const second = app();
    second.openAtStart(null);
    expect(second.state().open?.name).toBe("Kept");
    expect(second.state().notices).toEqual([{ kind: "openFailed", code: "BACKUP_NOT_COINLEAK" }]);
    second.close();

    rmSync(kept);
    const third = app();
    third.openAtStart(null);
    expect(third.state().open).toBeNull();
    expect(third.state().recent.map((f) => f.missing)).toEqual([true, false, true]);
  });

  it("the file named on the command line wins, and a bad one is said", () => {
    const first = app();
    first.open(writeFile("Recent", "a"));
    first.close();
    const second = app();
    second.openAtStart(writeFile("Asked", "b"));
    expect(second.state().open?.name).toBe("Asked");
    second.close();

    const third = app();
    third.openAtStart(join(folder, "nowhere.coinleak"));
    expect(third.state().open?.name).toBe("Asked");
    expect(third.state().notices).toEqual([{ kind: "openFailed", code: "FILE_NOT_READ" }]);
  });

  it("reads a command line", () => {
    expect(fileFromArgs(["coinleak", "--no-sandbox", "Home.coinleak"], "/x")).toBe(resolve("/x", "Home.coinleak"));
    const [url, path] =
      process.platform === "win32"
        ? ["file:///C:/a/My%20money.COINLEAK", "C:\\a\\My money.COINLEAK"]
        : ["file:///a/My%20money.COINLEAK", "/a/My money.COINLEAK"];
    expect(fileFromArgs(["coinleak", url], "/x")).toBe(path);
    expect(fileFromArgs(["electron", "."], "/x")).toBeNull();
    expect(fileFromArgs(["Home.coinleak"], "/x")).toBeNull();
  });

  it("finds a free name", () => {
    writeFile("Home", "a");
    writeFile("Home (2)", "a");
    expect(freeName(folder, "Home")).toBe(join(folder, "Home (3).coinleak"));
  });
});

describe("data from before", () => {
  /** The data from before profiles, as `coinleak.db` in the data folder. */
  function oldData(...rows: string[]): string {
    const path = join(dataDir, "coinleak.db");
    const db = openDatabase(path);
    for (const row of rows) addRow(db, row);
    db.close();
    return path;
  }
  const filesUnder = (dir: string) => (readdirSync(dir, { recursive: true }) as string[]).sort();

  it("is only offered at start: nothing is written anywhere", () => {
    oldData("rent");
    const before = filesUnder(root);
    const docs = app();
    docs.openAtStart(null);

    expect(docs.state().open).toBeNull();
    expect(docs.state().oldProfiles).toEqual([{ id: "me", name: "Me", transactions: 1 }]);
    expect(docs.state().recent).toEqual([]);
    docs.close();
    expect(filesUnder(root).filter((f) => !/\.db-(wal|shm)$/.test(f))).toEqual(before);
  });

  it("waits behind the most recent file, which opens as usual", () => {
    const first = app();
    first.open(writeFile("Home", "rent"));
    first.close();
    oldData("old");

    const docs = app();
    docs.openAtStart(null);
    expect(docs.state().open?.name).toBe("Home");
    expect(docs.state().oldProfiles.map((p) => p.id)).toEqual(["me"]);
  });

  it("is saved where the user says, opened, listed as recent and said once", () => {
    const source = oldData("rent");
    const bytes = readFileSync(source);
    const docs = app();
    const target = join(folder, "Household.coinleak");

    expect(docs.saveOldProfile("me", target)).toEqual({ transactions: 1 });
    expect(rowsIn(target)).toEqual(["rent"]);
    expect(rowsOf(docs.getDb())).toEqual(["rent"]);
    expect(docs.path()).toBe(target);
    expect(docs.state().recent.map((f) => f.name)).toEqual(["Household"]);
    expect(docs.state().notices).toEqual([{ kind: "savedAs", name: "Household" }]);
    expect(docs.state().oldProfiles).toEqual([]);
    expect(readFileSync(source).equals(bytes)).toBe(true);
    // It stays saved after a restart.
    docs.close();
    expect(app().state().oldProfiles).toEqual([]);
    for (const line of lines) expect(line).not.toContain("Household");
  });

  it("starts over the open file when saved onto it", () => {
    const home = writeFile("Home", "theirs");
    const docs = app();
    docs.open(home);
    addRow(docs.getDb(), "unsaved");
    oldData("old");

    docs.saveOldProfile("me", home);
    expect(rowsOf(docs.getDb())).toEqual(["old"]);
    expect(rowsIn(home)).toEqual(["old"]);
  });

  it("stays on the list when it cannot be written", () => {
    oldData("rent");
    const docs = app();
    expect(code(() => docs.saveOldProfile("me", join(root, "nowhere", "Me.coinleak")))).toBe("FILE_NOT_SAVED");
    expect(docs.state().oldProfiles.map((p) => p.id)).toEqual(["me"]);
    expect(docs.state().recent).toEqual([]);
    expect(docs.state().open).toBeNull();
  });

  it("is refused while a sync runs", () => {
    oldData("rent");
    syncing = true;
    expect(code(() => app().saveOldProfile("me", join(folder, "Me.coinleak")))).toBe("SYNC_IN_PROGRESS");
    expect(readdirSync(folder)).toEqual([]);
  });

  it("says so when the old list cannot be read", () => {
    mkdirSync(dataDir);
    writeFileSync(join(dataDir, "profiles.json"), "{ not json");
    const docs = app();
    docs.openAtStart(null);
    expect(docs.state().oldProfiles).toEqual([]);
    expect(docs.state().notices).toEqual([{ kind: "openFailed", code: "DATABASE" }]);
  });
});

describe("delete all data", () => {
  it("empties the data folder and leaves the files elsewhere", () => {
    const path = writeFile("Home", "rent");
    const docs = app();
    docs.open(path);
    addRow(docs.getDb(), "coffee");
    for (const name of ["coinleak.db", "profile-p2.db", "profiles.json", "profiles-moved.json", "coinleak.log", "not-ours.txt"]) {
      writeFileSync(join(dataDir, name), "x");
    }

    docs.deleteAll();
    expect(readdirSync(dataDir)).toEqual(["not-ours.txt"]);
    expect(rowsIn(path)).toEqual(["coffee", "rent"]);
    expect(docs.state()).toEqual({ open: null, recent: [], oldProfiles: [], notices: [] });
    expect(existsSync(path)).toBe(true);
  });

  it("is refused while a sync runs", () => {
    const docs = app();
    docs.open(writeFile("Home", "rent"));
    syncing = true;
    expect(code(() => docs.deleteAll())).toBe("SYNC_IN_PROGRESS");
    expect(docs.state().open).not.toBeNull();
  });
});

describe("logs", () => {
  it("never hold a path or a file name", () => {
    const docs = app();
    const path = writeFile("secret-home", "rent");
    docs.open(path);
    addRow(docs.getDb(), "secret-row");
    writeFile("secret-home", "rent", "secret-theirs");
    docs.check();
    docs.resolve("theirs");
    docs.openFromOutside(join(folder, "secret-missing.coinleak"));
    rmSync(folder, { recursive: true });
    addRow(docs.getDb(), "more");
    wait(docs);

    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) {
      expect(line).not.toContain(root);
      expect(line).not.toContain("secret");
    }
  });
});

describe("card bills already in a file (spec 61)", () => {
  /** A file as the matcher before spec 61 left it: a Direct line 5 days late, still flagged. */
  function writeOldFile(): string {
    const source = openDatabase(join(mkdtempSync(join(root, "old-")), "coinleak.db"));
    const bought = { date: "2026-03-03", amount: -4500, description: "shop", processedDate: "2026-03-03" };
    ingest(source, [card("4321", [txn(bought)])], { now: NOW });
    ingest(source, [bank([txn({ date: "2026-03-08", amount: -4500, description: "דירקט" })])], { now: NOW });
    source
      .prepare("UPDATE transactions SET internal = 0, possible_card_bill = 1, card_bill_account_id = NULL, card_bill_style = NULL, card_bill_date = NULL, card_bill_txn_id = NULL")
      .run();
    const path = join(folder, "Old.coinleak");
    writeBackup(source, path);
    source.close();
    return path;
  }

  const internalIn = (db: ReturnType<typeof openDatabase>) =>
    (db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE internal = 1").get() as { n: number }).n;
  const upgradeLines = () => lines.filter((l) => l.includes("card_bills upgraded"));

  it("are fixed on open, saved back to the file, once", () => {
    const path = writeOldFile();
    const docs = app();
    docs.open(path);
    expect(internalIn(docs.getDb())).toBe(1);
    wait(docs);
    expect(docs.state().open).toMatchObject({ save: "saved", conflict: false });
    expect(upgradeLines()).toHaveLength(1);
    expect(upgradeLines()[0]).toMatch(/card_bills upgraded matched=1 flagged=0 handed_back=0$/);
    docs.close();

    const saved = readFileSync(path);
    const next = app();
    next.open(path);
    expect(internalIn(next.getDb())).toBe(1);
    wait(next);
    next.close();
    expect(upgradeLines()).toHaveLength(1);
    expect(readFileSync(path).equals(saved)).toBe(true);
  });
});
