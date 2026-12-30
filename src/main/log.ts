// The one place main writes a log line (spec 47, F101). Only fixed words and
// numbers get through: every field has a checker, and a value that fails it
// is written as "?". Never text from a user, a bank, a library or the OS.

import { appendFileSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { ERROR_MESSAGES } from "@shared/errors";
import { BROWSER_KINDS } from "./sync/find-browser";
import { FAILURE_REASONS } from "./sync/errors";
import { CHANNELS } from "@shared/ipc";
import { isProviderId } from "@shared/providers";
import { ROUTE_NAMES, UPDATE_VERSION, WINDOW_FAILURES, type SyncStage } from "@shared/types";

export const LOG_FILE = "coinleak.log";
export const OLD_LOG_FILE = "coinleak.1.log";
const MAX_LOG_BYTES = 1024 * 1024;

type Level = "log" | "warn" | "error";

/** Every area and event there is, with how loudly it goes to the console. */
const EVENTS = {
  // spec 58: install and uninstall log here too, never a path.
  app: { start_failed: "error", uncaught: "error", install: "log", uninstall: "log", install_failed: "error" },
  ipc: { failed: "error" },
  sync: {
    stage: "log",
    browser: "log",
    timing: "log",
    failed: "error",
    library_failed: "error",
    // The bank's login page answered with an HTTP error; the window stays open for a bot check (spec 64).
    login_page_error: "warn",
    // Where the sync window went during the login wait, and where it was when the wait gave up (spec 70).
    nav: "log",
    login_at: "warn",
    // A host the sync window blocked, after a failed sync: which outside service the bank page wanted.
    blocked_host: "warn",
    scan_failed: "warn",
    old_profile_not_deleted: "warn",
    profile_not_deleted: "warn",
  },
  backup: { saved: "log", exported: "log" },
  // spec 71: a report sent on the user's click. Its number or a fixed code, never the relay's text.
  report: { sent: "log", send_failed: "error" },
  security: { blocked: "warn" },
  window: { failed: "error", dropped: "warn" },
  update: { checked: "log", available: "log", downloaded: "log", failed: "warn", blocked: "warn", installing: "log" },
  db: { open_failed: "error" },
  // spec 72: a bank's own file, in counts.
  import: { file: "log" },
  // spec 61: the one-time rematch of a file's card bills, in counts.
  card_bills: { upgraded: "log" },
  // spec 56: CoinLeak files. Never a path or a file name.
  file: {
    opened: "log",
    open_failed: "error",
    save_failed: "error",
    conflict: "warn",
    updated: "log",
    resolved: "log",
    created: "log",
    open_file: "log",
    moved: "log",
    move_failed: "error",
    check_failed: "error",
  },
} as const satisfies Record<string, Record<string, Level>>;

export type LogArea = keyof typeof EVENTS;
type EventOf<A extends LogArea> = keyof (typeof EVENTS)[A] & string;

const STAGES: Record<SyncStage, true> = {
  opening_browser: true,
  waiting_for_login: true,
  downloading: true,
  saving: true,
  done: true,
  failed: true,
};

const isOneOf = (list: readonly string[]) => (v: unknown) => typeof v === "string" && list.includes(v);
const isCount = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
// "index.js:123:45", five at most, comma between; none is fine.
const FRAME = "[A-Za-z0-9_.-]+\\.js:\\d+:\\d+";
const FRAMES = new RegExp(`^(${FRAME}(,${FRAME}){0,4})?$`);
// A bare host name ("www.google.com"): labels of letters, digits and dashes. Never a path, port or query.
const HOST = /^(?=.{1,80}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

// A masked URL path (spec 70): no digit, query, "%", "=" or "@" can pass.
const SAFE_PATH = /^\/[A-Za-z#_.~*/-]{0,119}$/;

/** Each field key and what it may hold. A key not listed here is written as `key=?`. */
const CHECKS: Record<string, (v: unknown) => boolean> = {
  code: (v) => typeof v === "string" && Object.hasOwn(ERROR_MESSAGES, v),
  provider: (v) => isProviderId(v),
  stage: (v) => typeof v === "string" && Object.hasOwn(STAGES, v),
  mode: isOneOf(["quick", "full"]),
  browser: isOneOf(BROWSER_KINDS),
  reason: isOneOf(FAILURE_REASONS),
  channel: isOneOf(CHANNELS),
  route: isOneOf(ROUTE_NAMES),
  failure: isOneOf(WINDOW_FAILURES),
  via: isOneOf(["exception", "rejection"]),
  frames: (v) => typeof v === "string" && FRAMES.test(v),
  // "other" stands for a host that is not the bank's (spec 70).
  host: (v) => v === "other" || (typeof v === "string" && HOST.test(v)),
  path: (v) => typeof v === "string" && SAFE_PATH.test(v),
  ready: isOneOf(["yes", "no", "none"]),
  version: (v) => typeof v === "string" && UPDATE_VERSION.test(v),
  // spec 71: a report's number.
  id: isCount,
  // An HTTP status.
  status: (v) => Number.isInteger(v) && Number(v) >= 100 && Number(v) <= 599,
  loginMs: isCount,
  downloadMs: isCount,
  saveMs: isCount,
  accounts: isCount,
  rows: isCount,
  transactions: isCount,
  n: isCount,
  added: isCount,
  skipped: isCount,
  unreadable: isCount,
  // The first 8 characters of a header row's hash (spec 72).
  layout: (v) => typeof v === "string" && /^[0-9a-f]{8}$/.test(v),
  matched: isCount,
  flagged: isCount,
  handed_back: isCount,
};

export type LogFields = Partial<Record<string, unknown>>;

let logDir: string | undefined;
let appVersion = "?";

/** Where the log file goes and which version to stamp. Until called, lines go to the console only. */
export function initLog(dataDir: string, version: string): void {
  logDir = dataDir;
  appVersion = /^[0-9A-Za-z.+-]{1,20}$/.test(version) ? version : "?";
}

export function logEvent<A extends LogArea>(area: A, event: EventOf<A>, fields: LogFields = {}): void {
  const level: Level = (EVENTS[area] as Record<string, Level>)[event] ?? "log";
  const line = `${new Date().toISOString()} ${appVersion} ${area} ${event}${fieldText(fields)}`;
  console[level](line);
  writeLine(line);
}

function fieldText(fields: LogFields): string {
  let text = "";
  for (const [key, value] of Object.entries(fields)) {
    // A key we never listed is a mistake in the code, and could be anything.
    const name = /^[A-Za-z_]{1,20}$/.test(key) ? key : "?";
    const check = Object.hasOwn(CHECKS, key) ? CHECKS[key] : undefined;
    const ok = check !== undefined && check(value);
    text += ` ${name}=${ok ? (typeof value === "number" ? Math.round(value) : String(value)) : "?"}`;
  }
  return text;
}

/** Appends one line. Never throws: a log that cannot be written must not break the app. */
function writeLine(line: string): void {
  if (!logDir) return;
  try {
    const path = join(logDir, LOG_FILE);
    if (sizeOf(path) > MAX_LOG_BYTES) {
      rmSync(join(logDir, OLD_LOG_FILE), { force: true });
      renameSync(path, join(logDir, OLD_LOG_FILE));
    }
    appendFileSync(path, `${line}\n`, { mode: 0o600 });
  } catch {
    // Nothing to do: the console line above is still there.
  }
}

function sizeOf(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

/** The last `n` lines, oldest first, across the old file and the current one. */
export function readLogTail(n: number): string[] {
  if (!logDir) return [];
  const lines: string[] = [];
  for (const name of [OLD_LOG_FILE, LOG_FILE]) {
    try {
      lines.push(...readFileSync(join(logDir, name), "utf8").split("\n").filter((l) => l !== ""));
    } catch {
      // A missing file is normal.
    }
  }
  return lines.slice(-n);
}

/** Up to five of our own stack frames as `index.js:<line>:<col>`, never a path or the error's text. */
export function framesOf(error: unknown): string {
  const stack = error instanceof Error ? error.stack : undefined;
  if (typeof stack !== "string") return "";
  const frames: string[] = [];
  for (const m of stack.matchAll(/[\\/]out[\\/]main[\\/]([A-Za-z0-9_.-]+\.js):(\d+):(\d+)/g)) {
    frames.push(`${m[1]}:${m[2]}:${m[3]}`);
    if (frames.length === 5) break;
  }
  return frames.join(",");
}
