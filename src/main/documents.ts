// The open CoinLeak file (spec 56). The file the user picked is never edited:
// CoinLeak works on a copy in `working/` in the data folder and writes the
// whole of it back after changes. Also the recent list and the choice when
// the file was changed on another computer. No Electron here, and no log
// line holds a path or a file name.

import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKUP_MAX_BYTES, checkBackup, openDatabase, trimRestored, writeBackup, type Db } from "@core/db";
import { createDemoDatabase } from "@core/demo";
import { upgradeCardBills } from "@core/ledger";
import { refreshShared } from "@core/import";
import { CodedError, toAppError } from "@shared/errors";
import type { FileNotice, FileState, OldProfile, RestoreCounts, RestoreKeep } from "@shared/types";
import { logEvent } from "./log";
import { listOldProfiles, markOldProfileSaved, writeOldProfile } from "./profiles";

/** Changes are written back once they have been quiet this long. */
export const SAVE_AFTER_MS = 2_000;
/** How often the file on disk is looked at while open (also on window focus). */
export const CHECK_EVERY_MS = 30_000;
const RETRY_AFTER_MS = 10_000;
export const RECENT_MAX = 10;

const WORKING = "working";
const RECENT_FILE = "recent.json";
const EXTENSION = ".coinleak";

/** The file as it was last read or written. */
interface Stamp {
  size: number;
  mtimeMs: number;
  sha256: string;
}

/** Kept next to each working copy, so a restart knows whether it holds unsaved changes. */
interface Meta extends Stamp {
  path: string;
  dirty: boolean;
}

interface Doc {
  db: Db;
  /** Null for the demo, which has no file. */
  meta: Meta | null;
  /** `total_changes()` as last seen: it grows with every row changed. */
  seen: number;
  changedAt: number;
  checkedAt: number;
  /** Set once the window was told the file on disk needs a newer app. */
  toldNewer?: boolean;
  failedAt: number | null;
  conflict: boolean;
}

export type NewFileContent = { from: "empty" } | { from: "demo" } | { from: "file"; source: string; keep: RestoreKeep };

export interface DocumentsDeps {
  dataDir: string;
  now?: () => Date;
  isSyncing(): boolean;
  /** Another file, or other contents, is open now: the window starts over. */
  onReplaced(): void;
  /** The saved state, the recent list or a notice changed. */
  onState(state: FileState): void;
}

export type Documents = ReturnType<typeof createDocuments>;

export function createDocuments(deps: DocumentsDeps) {
  const { dataDir } = deps;
  const now = deps.now ?? (() => new Date());
  const workDir = join(dataDir, WORKING);
  let doc: Doc | undefined;
  let notices: FileNotice[] = [];
  /** The data from before that is not a file yet. Read once: nothing writes those databases any more. */
  let old: OldProfile[] | undefined;

  function oldProfiles(): OldProfile[] {
    if (!old) {
      try {
        old = listOldProfiles(dataDir);
      } catch (e) {
        old = [];
        const { code } = toAppError(e);
        logEvent("file", "move_failed", { code });
        notices = [...notices, { kind: "openFailed", code }];
      }
    }
    return old;
  }

  const state = (): FileState => ({
    open: doc
      ? {
          name: doc.meta ? nameOf(doc.meta.path) : "",
          demo: doc.meta === null,
          save: !doc.meta?.dirty ? "saved" : doc.failedAt === null ? "unsaved" : "failed",
          conflict: doc.conflict,
        }
      : null,
    recent: readRecent().map((path) => ({ name: nameOf(path), folder: dirname(path), missing: !existsSync(path) })),
    // Before `notices`: an old list that cannot be read adds one.
    oldProfiles: oldProfiles(),
    notices: [...notices],
  });
  const publish = (): void => deps.onState(state());

  function notice(next: FileNotice): void {
    notices = [...notices.filter((n) => n.kind !== next.kind), next];
    publish();
  }

  function refuseWhileSyncing(): void {
    if (deps.isSyncing()) throw new CodedError("SYNC_IN_PROGRESS");
  }

  // ---- the recent list ----

  function readRecent(): string[] {
    try {
      const { files } = JSON.parse(readFileSync(join(dataDir, RECENT_FILE), "utf8")) as { files: unknown };
      return Array.isArray(files) ? files.filter((f) => typeof f === "string").slice(0, RECENT_MAX) : [];
    } catch {
      return [];
    }
  }

  function writeRecent(files: string[]): void {
    writeJson(join(dataDir, RECENT_FILE), { files: [...new Set(files)].slice(0, RECENT_MAX) });
    dropUnlistedCopies();
  }

  const remember = (path: string): void => writeRecent([path, ...readRecent()]);

  /** A working copy of a file no longer listed goes, unless it holds changes the file never got. */
  function dropUnlistedCopies(): void {
    if (!existsSync(workDir)) return;
    const keep = new Set([...readRecent(), doc?.meta?.path].filter((p) => p !== undefined).map(idOf));
    for (const name of readdirSync(workDir)) {
      const id = /^([0-9a-f]{16})\.json$/.exec(name)?.[1];
      if (id && !keep.has(id) && readMeta(id)?.dirty === false) {
        removeDatabaseFiles(workingDb(id));
        rmSync(join(workDir, name), { force: true });
      }
    }
  }

  // ---- working copies ----

  const workingDb = (id: string): string => join(workDir, `${id}.db`);
  const tempDb = (): string => {
    mkdirSync(workDir, { recursive: true, mode: 0o700 });
    return join(workDir, `temp-${randomBytes(6).toString("hex")}.db`);
  };

  function readMeta(id: string): Meta | undefined {
    try {
      return JSON.parse(readFileSync(join(workDir, `${id}.json`), "utf8")) as Meta;
    } catch {
      return undefined;
    }
  }

  const writeMeta = (meta: Meta): void => writeJson(join(workDir, `${idOf(meta.path)}.json`), meta);

  /**
   * A private copy of a file the user picked, checked whole before anything
   * reads it. The user's file is only read, so no -wal appears beside it.
   */
  function checkedCopy(source: string): { temp: string; stamp: Stamp } {
    let size: number;
    let mtimeMs: number;
    try {
      const stat = statSync(source);
      if (!stat.isFile()) throw new CodedError("FILE_NOT_READ");
      ({ size, mtimeMs } = stat);
    } catch {
      throw new CodedError("FILE_NOT_READ");
    }
    if (size > BACKUP_MAX_BYTES) throw new CodedError("BACKUP_NOT_COINLEAK");
    const temp = tempDb();
    try {
      try {
        copyFileSync(source, temp, constants.COPYFILE_EXCL);
        if (process.platform !== "win32") chmodSync(temp, 0o600);
      } catch {
        throw new CodedError("FILE_NOT_READ");
      }
      checkBackup(temp);
      // A read-only check of a WAL file can leave empty side files.
      for (const side of [`${temp}-wal`, `${temp}-shm`]) rmSync(side, { force: true });
      return { temp, stamp: { size, mtimeMs, sha256: sha256(temp) } };
    } catch (e) {
      removeDatabaseFiles(temp);
      throw e;
    }
  }

  /** Puts a checked copy in place as the working copy of `path`, with nothing unsaved. */
  function takeCopy(path: string, copy: { temp: string; stamp: Stamp }): Meta {
    const work = workingDb(idOf(path));
    removeDatabaseFiles(work);
    renameSync(copy.temp, work);
    const meta: Meta = { path, ...copy.stamp, dirty: false };
    writeMeta(meta);
    return meta;
  }

  /**
   * The working copy to open for `path`. The file is the truth: an earlier
   * copy is used only while the file is as we last saw it, or when the copy
   * holds changes the file never got (then a changed file is a conflict).
   */
  function prepare(path: string): { meta: Meta; conflict: boolean } {
    const copy = checkedCopy(path);
    try {
      const id = idOf(path);
      const old = existsSync(workingDb(id)) ? readMeta(id) : undefined;
      const changed = old?.sha256 !== copy.stamp.sha256;
      if (old?.dirty) return { meta: { ...old, path }, conflict: changed };
      if (old && !changed) return { meta: { ...copy.stamp, path, dirty: false }, conflict: false };
      return { meta: takeCopy(path, copy), conflict: false };
    } finally {
      removeDatabaseFiles(copy.temp);
    }
  }

  function begin(db: Db, meta: Meta | null, conflict: boolean): void {
    let seen = totalChanges(db);
    // spec 61: once per file, before the window reads it.
    const upgraded = upgradeCardBills(db);
    if (upgraded) {
      const { matched, flagged, handedBack, changed } = upgraded;
      logEvent("card_bills", "upgraded", { matched, flagged, handed_back: handedBack });
      // Rows that changed count as unsaved and go back to the file. The stored
      // version alone does not rewrite a file: it goes with the next save.
      if (changed === 0) seen = totalChanges(db);
    }
    // spec 65: Splitwise rows count as this version counts them. A change is saved like any other.
    refreshShared(db);
    doc?.db.close();
    const at = now().getTime();
    doc = { db, meta, conflict, seen, changedAt: at, checkedAt: at, failedAt: null };
  }

  /** Forgets the open file without saving it. */
  function drop(): void {
    doc?.db.close();
    doc = undefined;
  }

  // ---- saving back ----

  /** Notices rows changed since the last look. */
  function noteChanges(): void {
    if (!doc?.meta) return;
    const total = totalChanges(doc.db);
    if (total === doc.seen) return;
    doc.seen = total;
    doc.changedAt = now().getTime();
    if (doc.meta.dirty) return;
    doc.meta = { ...doc.meta, dirty: true };
    writeMeta(doc.meta);
    publish();
  }

  /** The whole working copy over the file. Throws FILE_NOT_SAVED. */
  function write(open: Doc, path: string): void {
    writeBackup(open.db, path);
    open.meta = { path, ...stampOf(path), dirty: false };
    open.failedAt = null;
    open.conflict = false;
    writeMeta(open.meta);
  }

  /** Saves unsaved changes now. A file changed by someone else is never overwritten. */
  function flush(): void {
    noteChanges();
    if (!doc?.meta?.dirty || doc.conflict) return;
    const { path, sha256: known } = doc.meta;
    try {
      // A file that was moved or deleted is written again: the changes are not lost.
      if (existsSync(path) && sha256(path) !== known) {
        doc.conflict = true;
        logEvent("file", "conflict");
      } else {
        write(doc, path);
      }
    } catch (e) {
      doc.failedAt = now().getTime();
      logEvent("file", "save_failed", { code: e instanceof CodedError ? e.code : "FILE_NOT_SAVED" });
    }
    publish();
  }

  /** Looks at the file on disk: reloads another computer's version (then true), or flags a conflict. */
  function check(): boolean {
    if (!doc) return false;
    doc.checkedAt = now().getTime();
    if (!doc.meta || deps.isSyncing()) return false;
    noteChanges();
    const { meta } = doc;
    let disk: Stamp;
    try {
      const { size, mtimeMs } = statSync(meta.path);
      if (size === meta.size && mtimeMs === meta.mtimeMs) return false;
      disk = { size, mtimeMs, sha256: sha256(meta.path) };
    } catch {
      return false; // Gone or not readable just now: nothing to take over.
    }
    if (disk.sha256 === meta.sha256) {
      doc.meta = { ...meta, ...disk };
      writeMeta(doc.meta);
      if (!doc.conflict) return false;
      doc.conflict = false;
      publish();
      return false;
    }
    if (meta.dirty) {
      if (doc.conflict) return false;
      doc.conflict = true;
      logEvent("file", "conflict");
      publish();
      return false;
    }
    return reload(meta.path);
  }

  /** The file as it is now, in place of the open working copy. A broken or half-synced file is left for later. */
  function reload(path: string): boolean {
    let copy;
    try {
      copy = checkedCopy(path);
    } catch (e) {
      const { code } = toAppError(e);
      logEvent("file", "open_failed", { code });
      // The other computer has a newer CoinLeak: say so, once.
      if (code === "BACKUP_TOO_NEW" && doc && !doc.toldNewer) {
        doc.toldNewer = true;
        notice({ kind: "openFailed", code });
      }
      return false;
    }
    replace(path, copy);
    logEvent("file", "updated");
    notice({ kind: "updated" });
    return true;
  }

  function replace(path: string, copy: { temp: string; stamp: Stamp }): void {
    drop();
    const meta = takeCopy(path, copy);
    begin(openDatabase(workingDb(idOf(path))), meta, false);
    deps.onReplaced();
  }

  // ---- opening ----

  /** Opens a file and makes it the current one. A refused file leaves the current one open. */
  function open(file: string): void {
    refuseWhileSyncing();
    const path = realPath(file);
    if (doc?.meta && idOf(doc.meta.path) === idOf(path)) {
      remember(path);
      check();
      return;
    }
    flush();
    const { meta, conflict } = prepare(path);
    begin(openDatabase(workingDb(idOf(path))), meta, conflict);
    remember(path);
    logEvent("file", "opened");
    deps.onReplaced();
    publish();
  }

  /** Demo data as an unsaved file: a working copy only. */
  function openDemo(): void {
    refuseWhileSyncing();
    flush();
    if (doc && !doc.meta) drop();
    const path = join(workDir, "demo.db");
    mkdirSync(workDir, { recursive: true, mode: 0o700 });
    removeDatabaseFiles(path);
    createDemoDatabase(path, now());
    begin(openDatabase(path), null, false);
    deps.onReplaced();
    publish();
  }

  /** Writes a new file at `target` (empty, demo data, or from another file) and opens it. */
  function startNew(target: string, content: NewFileContent): void {
    refuseWhileSyncing();
    flush();
    const temp = tempDb();
    let brought: RestoreCounts | null = null;
    try {
      if (content.from === "demo") createDemoDatabase(temp, now());
      if (content.from === "file") {
        const copy = checkedCopy(content.source);
        renameSync(copy.temp, temp);
      }
      const db = openDatabase(temp);
      try {
        if (content.from === "file") brought = trimRestored(db, content.keep);
        writeBackup(db, target);
      } finally {
        db.close();
      }
    } finally {
      removeDatabaseFiles(temp);
    }
    openWritten(target);
    logEvent("file", "created");
    if (brought) notice({ kind: "created", brought });
  }

  /** Opens a file this app has just written. */
  function openWritten(target: string): void {
    const path = realPath(target);
    // Written over the open file or an earlier one: its old working copy must not come back.
    if (doc?.meta && idOf(doc.meta.path) === idOf(path)) drop();
    removeDatabaseFiles(workingDb(idOf(path)));
    rmSync(join(workDir, `${idOf(path)}.json`), { force: true });
    open(path);
  }

  /** Data from before, written where the user chose and opened. It leaves the list only once it opens. */
  function saveOldProfile(id: string, target: string): { transactions: number } {
    refuseWhileSyncing();
    flush();
    const saved = writeOldProfile(dataDir, id, target);
    openWritten(target);
    markOldProfileSaved(dataDir, id);
    old = undefined;
    notice({ kind: "savedAs", name: nameOf(target) });
    return saved;
  }

  return {
    getDb(): Db {
      if (!doc) throw new CodedError("DATABASE");
      return doc.db;
    },
    state,
    /** The open file, or null on the start screen and in the demo. */
    path: (): string | null => doc?.meta?.path ?? null,
    isDemo: (): boolean => doc !== undefined && doc.meta === null,
    hasConflict: (): boolean => doc?.conflict ?? false,
    open,
    openDemo,
    startNew,
    saveOldProfile,
    flush,
    check,

    /** A file from the command line or a second instance: a refusal is said in the window. */
    openFromOutside(file: string): boolean {
      try {
        open(file);
        return true;
      } catch (e) {
        const { code } = toAppError(e);
        logEvent("file", "open_failed", { code });
        notice({ kind: "openFailed", code });
        return false;
      }
    },

    /** At start: the file asked for, else the most recent one that still opens. */
    openAtStart(asked: string | null): void {
      if (asked && this.openFromOutside(asked)) return;
      for (const path of readRecent()) {
        if (existsSync(path) && this.openFromOutside(path)) return;
      }
    },

    openRecent(index: number): void {
      const path = readRecent()[index];
      if (path === undefined) throw new CodedError("BAD_REQUEST");
      open(path);
    },

    removeRecent(index: number): void {
      const files = readRecent();
      if (files[index] === undefined) throw new CodedError("BAD_REQUEST");
      writeRecent(files.filter((_, i) => i !== index));
      publish();
    },

    /** Save a copy: the open file stays the one in use. */
    saveCopy(target: string): { transactions: number } {
      if (!doc) throw new CodedError("DATABASE");
      flush();
      const path = realPath(target);
      // Over the open file it would skip the check for another computer's changes.
      if (doc.meta && idOf(doc.meta.path) === idOf(path)) throw new CodedError("FILE_NOT_SAVED");
      const saved = writeBackup(doc.db, path);
      // A kept demo has no other way back into the list.
      if (!doc.meta) remember(path);
      publish();
      return saved;
    },

    /** The banner's two answers when the file was changed on another computer. */
    resolve(use: "theirs" | "mine"): void {
      refuseWhileSyncing();
      if (!doc?.meta || !doc.conflict) throw new CodedError("BAD_REQUEST");
      const { path } = doc.meta;
      if (use === "mine") {
        write(doc, path);
        publish();
      } else {
        // Refused before anything is written when the other version is broken.
        const copy = checkedCopy(path);
        let kept: string;
        try {
          kept = freeName(dirname(path), `${nameOf(path)} (this computer, ${dayAndTime(now())})`);
          writeBackup(doc.db, kept);
        } catch (e) {
          removeDatabaseFiles(copy.temp);
          throw e;
        }
        replace(path, copy);
        notice({ kind: "keptCopy", name: basename(kept) });
      }
      logEvent("file", "resolved");
    },

    dismissNotice(kind: FileNotice["kind"]): void {
      notices = notices.filter((n) => n.kind !== kind);
      publish();
    },

    /** The timer: saves once changes are quiet, and looks at the file now and then. */
    tick(): void {
      if (!doc?.meta) return;
      noteChanges();
      const at = now().getTime();
      const quiet = at - doc.changedAt >= SAVE_AFTER_MS;
      const rested = doc.failedAt === null || at - doc.failedAt >= RETRY_AFTER_MS;
      // A sync is saved back once, when it ends.
      if (doc.meta.dirty && quiet && rested && !deps.isSyncing()) flush();
      if (at - doc.checkedAt >= CHECK_EVERY_MS) check();
    },

    /** Before quitting. */
    close(): void {
      try {
        flush();
      } finally {
        drop();
      }
    },

    /**
     * "Delete all CoinLeak data": the data folder only. Unsaved changes go to
     * the open file first; files elsewhere are otherwise not touched.
     */
    deleteAll(): void {
      refuseWhileSyncing();
      flush();
      drop();
      notices = [];
      old = undefined;
      deleteAllData(dataDir);
    },
  };
}

/** A SQLite database is up to three files: the file and its WAL and shared-memory files. */
export function removeDatabaseFiles(path: string): void {
  for (const file of [path, `${path}-wal`, `${path}-shm`]) rmSync(file, { force: true });
}

/** Files CoinLeak makes in the data folder, the old profile files included. */
const OUR_FILE = /^((profiles|profiles-moved|recent)\.json(\.tmp)?|[a-z0-9-]+\.db(-wal|-shm)?|coinleak(\.1)?\.log)$/;

/** Every file CoinLeak made in the data folder, found by name; files that are not ours stay. */
function deleteAllData(dataDir: string): void {
  if (!existsSync(dataDir)) return;
  for (const name of readdirSync(dataDir)) {
    if (name === WORKING || OUR_FILE.test(name)) rmSync(join(dataDir, name), { recursive: true, force: true });
  }
}

/** `<name>.coinleak` in `dir`, or `<name> (2).coinleak` and so on when taken. */
export function freeName(dir: string, name: string): string {
  let path = join(dir, `${name}${EXTENSION}`);
  for (let n = 2; existsSync(path); n++) path = join(dir, `${name} (${n})${EXTENSION}`);
  return path;
}

/** The file name the window shows, without its folder or `.coinleak`. */
export function nameOf(path: string): string {
  const name = basename(path);
  return extname(name).toLowerCase() === EXTENSION ? name.slice(0, -EXTENSION.length) : name;
}

/** The real file behind a link, so saving back never replaces the link itself. */
function realPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
}

/** Names the working copy of a file. Windows paths differ only in case for the same file. */
function idOf(path: string): string {
  const key = process.platform === "win32" ? path.toLowerCase() : path;
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function stampOf(path: string): Stamp {
  const { size, mtimeMs } = statSync(path);
  return { size, mtimeMs, sha256: sha256(path) };
}

function totalChanges(db: Db): number {
  return (db.prepare("SELECT total_changes() AS n").get() as { n: number }).n;
}

/** "26-11-2026 14-05", in this computer's time. */
function dayAndTime(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(date.getDate())}-${two(date.getMonth() + 1)}-${date.getFullYear()} ${two(date.getHours())}-${two(date.getMinutes())}`;
}

/** Temp file, then rename, so a crash never leaves half a file. */
function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(`${path}.tmp`, `${JSON.stringify(value)}\n`, { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}

/**
 * The CoinLeak file named on a command line (double-click in the file manager),
 * or null. Other arguments are Electron's and Chromium's own.
 */
export function fileFromArgs(argv: readonly string[], cwd: string): string | null {
  const named = argv.slice(1).filter((a) => !a.startsWith("-") && a.toLowerCase().endsWith(EXTENSION));
  const last = named.at(-1);
  if (!last) return null;
  try {
    // Some Linux launchers pass a file:// address.
    return last.startsWith("file:") ? fileURLToPath(last) : resolve(cwd, last);
  } catch {
    return null;
  }
}
