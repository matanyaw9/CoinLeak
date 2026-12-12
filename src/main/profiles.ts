// Data from before CoinLeak files (specs 56, 57): reads the old `profiles.json`
// and, when the user asks, writes one profile to the file they chose. Nothing
// is written unasked. The old list and databases are left as they are, as a
// safety net; a later version deletes this module and them.

import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDatabase, writeBackup } from "@core/db";
import { CodedError, toAppError } from "@shared/errors";
import type { OldProfile } from "@shared/types";
import { logEvent } from "./log";

const LIST_FILE = "profiles.json";
/** The profiles already saved as files. The name is from spec 56, which moved them. */
const MOVED_FILE = "profiles-moved.json";
// Database files stay inside the data folder: a name, never a path.
const SAFE_FILE = /^[a-z0-9-]+\.db$/;

interface Profile {
  id: string;
  name: string;
  file: string;
  demo: boolean;
}

interface ProfileList {
  current: string;
  profiles: Profile[];
}

/** The data from before profiles existed was the "Me" profile's. */
const FIRST_LIST: ProfileList = {
  current: "me",
  profiles: [{ id: "me", name: "Me", file: "coinleak.db", demo: false }],
};

/** The profiles not saved as a file yet, the one that was open first, then by last use. */
export function listOldProfiles(dataDir: string): OldProfile[] {
  return unsaved(dataDir).map(({ id, name, file }) => ({ id, name, transactions: countTransactions(join(dataDir, file)) }));
}

/** Writes one unsaved profile's data to `target`. The old database is only read. */
export function writeOldProfile(dataDir: string, id: string, target: string): { transactions: number } {
  const profile = unsaved(dataDir).find((p) => p.id === id);
  if (!profile) throw new CodedError("BAD_REQUEST");
  try {
    return writeDatabase(join(dataDir, profile.file), target);
  } catch (e) {
    logEvent("file", "move_failed", { code: toAppError(e).code });
    throw e;
  }
}

/** Takes a profile off the list, once its file is written and opens. */
export function markOldProfileSaved(dataDir: string, id: string): void {
  writeMoved(dataDir, [...readMoved(dataDir), id]);
  logEvent("file", "moved", { n: 1 });
}

function unsaved(dataDir: string): Profile[] {
  if (!existsSync(join(dataDir, LIST_FILE)) && !existsSync(join(dataDir, "coinleak.db"))) return [];
  const list = readProfiles(dataDir);
  const moved = readMoved(dataDir);
  const lastUse = (p: Profile) => (p.id === list.current ? Infinity : changedAt(join(dataDir, p.file)));
  return list.profiles.filter((p) => !p.demo && !moved.includes(p.id)).sort((a, b) => lastUse(b) - lastUse(a));
}

/** Trash not counted. Null when the database cannot be read. One added but never opened has no file yet. */
function countTransactions(path: string): number | null {
  if (!existsSync(path)) return 0;
  try {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      return (db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE trashed_at IS NULL").get() as { n: number }).n;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/** A profile with no database file yet is saved as an empty one. */
function writeDatabase(path: string, target: string): { transactions: number } {
  const db = existsSync(path) ? new DatabaseSync(path, { readOnly: true }) : openDatabase(path);
  try {
    return writeBackup(db, target);
  } finally {
    db.close();
  }
}

/** A broken list is DATABASE, never replaced. */
function readProfiles(dataDir: string): ProfileList {
  const path = join(dataDir, LIST_FILE);
  if (!existsSync(path)) return FIRST_LIST;
  let list: unknown;
  try {
    list = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new CodedError("DATABASE");
  }
  if (!isProfileList(list)) throw new CodedError("DATABASE");
  return list;
}

function isProfileList(value: unknown): value is ProfileList {
  if (typeof value !== "object" || value === null) return false;
  const list = value as Partial<ProfileList>;
  return (
    Array.isArray(list.profiles) &&
    list.profiles.every(
      (p: Partial<Profile>) =>
        typeof p === "object" &&
        p !== null &&
        typeof p.id === "string" &&
        typeof p.name === "string" &&
        typeof p.file === "string" &&
        SAFE_FILE.test(p.file) &&
        typeof p.demo === "boolean",
    )
  );
}

/** A profile name as a file name every system accepts. */
export function fileName(profile: string): string {
  const safe = profile
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    // Windows refuses a name ending in a dot, and a leading dot hides the file elsewhere.
    .replace(/^\.+|\.+$/g, "")
    .trim();
  // Windows also keeps a few device names for itself.
  if (safe === "" || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(safe)) return `CoinLeak ${safe}`.trim();
  return safe;
}

function changedAt(path: string): number {
  return Math.max(0, ...[path, `${path}-wal`].map((f) => (existsSync(f) ? statSync(f).mtimeMs : 0)));
}

function readMoved(dataDir: string): string[] {
  try {
    const { ids } = JSON.parse(readFileSync(join(dataDir, MOVED_FILE), "utf8")) as { ids: unknown };
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function writeMoved(dataDir: string, ids: string[]): void {
  const path = join(dataDir, MOVED_FILE);
  writeFileSync(`${path}.tmp`, `${JSON.stringify({ ids })}\n`, { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}
