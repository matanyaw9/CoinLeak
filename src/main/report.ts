// The troubleshooting report (spec 47, F101): plain text built from counts,
// provider ids and the log tail, and the five diag:* handlers. Never a name,
// a path, a note or an amount. It leaves the computer only when the user
// presses Send report (spec 71), and report-relay.ts posts it.

import { basename } from "node:path";
import type { Db } from "@core/db";
import { cardBillCounts, israelToday } from "@core/ledger";
import { getSetting } from "@core/settings";
import { CodedError } from "@shared/errors";
import { isProviderId } from "@shared/providers";
import { ROUTE_NAMES, WINDOW_FAILURES, type ProviderId, type RouteName, type WindowFailure } from "@shared/types";
import type { FileDialogs } from "./backup";
import { refuseDataFolder, writeWholeFile } from "./backup";
import type { Handlers } from "./ipc";
import { logEvent, readLogTail } from "./log";
import { canSend, postReport, RelayError, type Relay } from "./report-relay";
import { rememberSaved } from "./saved-file";

const LOG_LINES = 300;
const DAY_MS = 86_400_000;
/** The relay takes this much of a report (spec 71). */
const MAX_REPORT_CHARS = 60_000;
const MAX_NOTE_CHARS = 1000;
/** At most one send in this long, to stop double clicks and loops. */
const SEND_GAP_MS = 60_000;
/** At most this many window failure lines a minute; the rest are counted. */
const WINDOW_LINES_PER_MINUTE = 20;

export interface ReportInput {
  version: string;
  electron: string;
  chrome: string;
  osName: string;
  osRelease: string;
  arch: string;
  now: Date;
  /** The open file's database, or none when nothing is open. */
  db: Db | undefined;
  /** What is open: a file, the demo or nothing. Never its name. */
  open: "file" | "demo" | "none";
  recentCount: number;
  logLines: string[];
}

/** The whole report as the window shows, copies and saves it. */
export function buildReport(input: ReportInput): string {
  const { db } = input;
  const lines = [
    "CoinLeak troubleshooting report",
    `Made: ${input.now.toISOString()}`,
    "",
    `App version: ${input.version}`,
    `Electron: ${input.electron}`,
    `Chrome: ${input.chrome}`,
    `System: ${input.osName} ${input.osRelease} ${input.arch}`,
    `Schema version: ${db ? schemaVersion(db) : "database not open"}`,
    `Open: ${input.open}; recent files: ${input.recentCount}`,
  ];
  if (db) {
    const c = counts(db);
    lines.push(`Open file: ${c.transactions} transactions, ${c.categories} categories, ${c.rules} rules, ${c.accounts} accounts`);
    lines.push("Banks:");
    const banks = bankLines(db, input.now);
    lines.push(...(banks.length > 0 ? banks : ["  none added"]));
    lines.push(cardBillLine(db));
  }
  lines.push("", `Log (last ${LOG_LINES} lines):`, ...input.logLines.slice(-LOG_LINES));
  return `${lines.join("\n")}\n`;
}

/**
 * At most `max` characters. The head (versions, counts, banks) stays, since
 * the relay checks its first line; the oldest log lines go first.
 */
export function cutReport(text: string, max = MAX_REPORT_CHARS): string {
  if (text.length <= max) return text;
  const log = text.indexOf("\nLog (last ");
  const head = text.slice(0, text.indexOf("\n", log + 1) + 1);
  const newest = text.slice(-(max - head.length));
  // Whole lines only.
  return head + newest.slice(newest.indexOf("\n") + 1);
}

function schemaVersion(db: Db): number {
  const row = db.prepare("SELECT MAX(version) AS v FROM schema_migrations").get() as { v: number | null };
  return row.v ?? 0;
}

function counts(db: Db): { transactions: number; categories: number; rules: number; accounts: number } {
  const one = (sql: string): number => (db.prepare(sql).get() as { n: number }).n;
  return {
    transactions: one("SELECT COUNT(*) AS n FROM transactions WHERE trashed_at IS NULL"),
    categories: one("SELECT COUNT(*) AS n FROM categories"),
    rules: one("SELECT COUNT(*) AS n FROM rules"),
    accounts: one("SELECT COUNT(*) AS n FROM accounts"),
  };
}

/** Each added bank: its provider id and the days since its last saved sync, or "never". */
function bankLines(db: Db, now: Date): string[] {
  const added = new Set<ProviderId>(getSetting(db, "addedProviders"));
  for (const row of db.prepare("SELECT DISTINCT provider FROM accounts").all() as { provider: string }[]) {
    if (isProviderId(row.provider)) added.add(row.provider);
  }
  const last = db.prepare("SELECT provider, MAX(synced_at) AS at FROM sync_runs GROUP BY provider").all() as {
    provider: string;
    at: string;
  }[];
  return [...added].sort().map((id) => {
    const at = last.find((r) => r.provider === id)?.at;
    const days = at === undefined ? NaN : Math.floor((now.getTime() - new Date(at).getTime()) / DAY_MS);
    return `  ${id}: last good sync ${Number.isFinite(days) ? `${Math.max(0, days)} days ago` : "never"}`;
  });
}

export interface DiagDeps {
  version: string;
  dataDir: string;
  getDb(): Db;
  /** Whether a file or the demo is open, and how many files are listed. */
  files(): { open: ReportInput["open"]; recent: number };
  dialogs: FileDialogs;
  now(): Date;
  /** Electron's clipboard unless a test passes a fake. */
  writeClipboard(text: string): void;
  /** Where diag:send posts (spec 71). */
  relay: Relay;
  /** What the running app is made of; Electron's and Node's own values unless a test passes fakes. */
  system(): { electron: string; chrome: string; osName: string; osRelease: string; arch: string };
}

type DiagChannel = "diag:report" | "diag:send" | "diag:copy" | "diag:save" | "diag:windowError";

export function diagHandlers(deps: DiagDeps): Pick<Handlers, DiagChannel> {
  let kept: string | undefined;
  let lastSend: number | undefined;
  let windowStart = 0;
  let windowLines = 0;
  let dropped = 0;

  const flushDropped = (): void => {
    if (dropped > 0) logEvent("window", "dropped", { n: dropped });
    dropped = 0;
  };
  const keptText = (): string => {
    if (kept === undefined) throw new CodedError("BAD_REQUEST");
    return kept;
  };
  /** Seconds until another send is allowed; 0 when one is. A clock set back never locks it. */
  const waitSeconds = (): number => {
    if (lastSend === undefined) return 0;
    const since = deps.now().getTime() - lastSend;
    return since < 0 || since >= SEND_GAP_MS ? 0 : Math.ceil((SEND_GAP_MS - since) / 1000);
  };

  return {
    "diag:report": () => {
      flushDropped();
      let db: Db | undefined;
      try {
        db = deps.getDb();
      } catch {
        db = undefined;
      }
      const { open, recent } = deps.files();
      kept = cutReport(
        buildReport({
          version: deps.version,
          ...deps.system(),
          now: deps.now(),
          db,
          open,
          recentCount: recent,
          logLines: readLogTail(LOG_LINES),
        }),
      );
      return { text: kept, canSend: canSend(deps.relay.url), waitSeconds: waitSeconds() };
    },
    "diag:send": async (args) => {
      const { note } = (args ?? {}) as { note?: unknown };
      if (typeof note !== "string" || note.length > MAX_NOTE_CHARS) throw new CodedError("BAD_REQUEST");
      // The text the window showed: it was built here, and never comes back from the window.
      const report = keptText();
      if (!canSend(deps.relay.url)) throw new CodedError("REPORT_NOT_SET_UP");
      if (waitSeconds() > 0) throw new CodedError("REPORT_TOO_SOON");
      lastSend = deps.now().getTime();
      try {
        const id = await postReport(deps.relay, { report, note, version: deps.version });
        logEvent("report", "sent", { id });
        return { id };
      } catch (e) {
        const status = e instanceof RelayError ? e.status : undefined;
        logEvent("report", "send_failed", { code: "REPORT_SEND_FAILED", ...(status !== undefined && { status }) });
        throw new CodedError("REPORT_SEND_FAILED");
      }
    },
    "diag:copy": () => {
      deps.writeClipboard(keptText());
      return null;
    },
    "diag:save": async () => {
      const text = keptText();
      const path = await deps.dialogs.save("report", `CoinLeak report ${israelToday(deps.now())}.txt`);
      if (!path) return null;
      refuseDataFolder(deps.dataDir, path);
      writeWholeFile(path, text);
      rememberSaved(path);
      return { fileName: basename(path) };
    },
    "diag:windowError": (args) => {
      const { failure, route } = (args ?? {}) as { failure?: unknown; route?: unknown };
      if (!WINDOW_FAILURES.includes(failure as WindowFailure) || !ROUTE_NAMES.includes(route as RouteName)) {
        throw new CodedError("BAD_REQUEST");
      }
      const at = deps.now().getTime();
      if (at - windowStart >= 60_000 || at < windowStart) {
        flushDropped();
        windowStart = at;
        windowLines = 0;
      }
      if (windowLines < WINDOW_LINES_PER_MINUTE) {
        windowLines++;
        logEvent("window", "failed", { failure, route });
      } else {
        dropped++;
      }
      return null;
    },
  };
}

/**
 * Counts only (owner, 2026-12-05): card-paying bank lines matched to a card,
 * those marked "card bill?" by why nothing matched (spec 61), and those the
 * user marked, so a report shows whether card payments are counted twice.
 */
function cardBillLine(db: Db): string {
  const { matched, flagged: f, byHand, cards } = cardBillCounts(db);
  const unmatched = Object.values(f).reduce((sum, n) => sum + n, 0);
  const why = `far ${f.same_amount_far}, taken ${f.same_amount_taken}, bill day ${f.bill_day_differs}, no purchase ${f.no_purchase}, no card ${f.no_card}`;
  return `Card bills: ${matched} matched, ${unmatched} card bill? (${why}), ${byHand} marked by hand, ${cards} cards synced`;
}
