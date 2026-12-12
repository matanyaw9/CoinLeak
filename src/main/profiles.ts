// The one-time move from profiles to CoinLeak files (spec 56): reads the old
// `profiles.json` and writes each profile, except the Demo, to a `.coinleak`
// file. The old list and databases are left as they are, as a safety net; a
// later version deletes this module and them.

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDatabase, writeBackup } from "@core/db";
import { CodedError, toAppError } from "@shared/errors";
import { freeName } from "./documents";
import { logEvent } from "./log";

const LIST_FILE = "profiles.json";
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

export interface MoveResult {
  /** The new files' paths, the one that was open first, then by last use. */
  files: string[];
  /** Names of the profiles that could not be moved; the next start tries again. */
  failed: string[];
}

/** Moves what has not been moved yet into `folder`. Null when there is nothing to do. */
export function moveProfiles(dataDir: string, folder: string): MoveResult | null {
  if (!existsSync(join(dataDir, LIST_FILE)) && !existsSync(join(dataDir, "coinleak.db"))) return null;
  let list: ProfileList;
  try {
    list = readProfiles(dataDir);
  } catch (e) {
    logEvent("file", "move_failed", { code: toAppError(e).code });
    return { files: [], failed: [LIST_FILE] };
  }
  const moved = readMoved(dataDir);
  const lastUse = (p: Profile) => (p.id === list.current ? Infinity : changedAt(join(dataDir, p.file)));
  const todo = list.profiles.filter((p) => !p.demo && !moved.includes(p.id)).sort((a, b) => lastUse(b) - lastUse(a));
  if (todo.length === 0) return null;

  const result: MoveResult = { files: [], failed: [] };
  for (const profile of todo) {
    try {
      mkdirSync(folder, { recursive: true });
      const target = freeName(folder, fileName(profile.name));
      writeDatabase(join(dataDir, profile.file), target);
      moved.push(profile.id);
      writeMoved(dataDir, moved);
      result.files.push(target);
    } catch (e) {
      logEvent("file", "move_failed", { code: toAppError(e).code });
      result.failed.push(profile.name);
    }
  }
  logEvent("file", "moved", { n: result.files.length });
  return result;
}

/** The old database is only read. One added but never opened has no file yet and moves as an empty one. */
function writeDatabase(path: string, target: string): void {
  const db = existsSync(path) ? new DatabaseSync(path, { readOnly: true }) : openDatabase(path);
  try {
    writeBackup(db, target);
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
