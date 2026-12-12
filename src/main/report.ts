// The troubleshooting report (spec 47, F101): plain text built from counts,
// provider ids and the log tail, and the four diag:* handlers. Never a name,
// a path, a note or an amount. The app never sends it anywhere.

import { basename } from "node:path";
import type { Db } from "@core/db";
import { israelToday } from "@core/ledger";
import { getSetting } from "@core/settings";
import { CodedError } from "@shared/errors";
import { isProviderId } from "@shared/providers";
import { ROUTE_NAMES, WINDOW_FAILURES, type ProviderId, type RouteName, type WindowFailure } from "@shared/types";
import type { FileDialogs } from "./backup";
import { refuseDataFolder, writeWholeFile } from "./backup";
import type { Handlers } from "./ipc";
import { logEvent, readLogTail } from "./log";
import { rememberSaved } from "./saved-file";
import { readProfiles } from "./profiles";

const LOG_LINES = 300;
const DAY_MS = 86_400_000;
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
  /** The open profile's database, or none when it would not open. */
  db: Db | undefined;
  profileCount: number;
  hasDemo: boolean;
  openIsDemo: boolean;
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
    `Profiles: ${input.profileCount} (demo profile: ${input.hasDemo ? "yes" : "no"}; open profile is demo: ${input.openIsDemo ? "yes" : "no"})`,
  ];
  if (db) {
    const c = counts(db);
    lines.push(`Open profile: ${c.transactions} transactions, ${c.categories} categories, ${c.rules} rules, ${c.accounts} accounts`);
    lines.push("Banks:");
    const banks = bankLines(db, input.now);
    lines.push(...(banks.length > 0 ? banks : ["  none added"]));
    lines.push(cardBillLine(db));
  }
  lines.push("", `Log (last ${LOG_LINES} lines):`, ...input.logLines.slice(-LOG_LINES));
  return `${lines.join("\n")}\n`;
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
  dialogs: FileDialogs;
  now(): Date;
  /** Electron's clipboard unless a test passes a fake. */
  writeClipboard(text: string): void;
  /** What the running app is made of; Electron's and Node's own values unless a test passes fakes. */
  system(): { electron: string; chrome: string; osName: string; osRelease: string; arch: string };
}

type DiagChannel = "diag:report" | "diag:copy" | "diag:save" | "diag:windowError";

export function diagHandlers(deps: DiagDeps): Pick<Handlers, DiagChannel> {
  let kept: string | undefined;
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

  return {
    "diag:report": () => {
      flushDropped();
      let db: Db | undefined;
      try {
        db = deps.getDb();
      } catch {
        db = undefined;
      }
      const list = readProfiles(deps.dataDir);
      kept = buildReport({
        version: deps.version,
        ...deps.system(),
        now: deps.now(),
        db,
        profileCount: list.profiles.length,
        hasDemo: list.profiles.some((p) => p.demo),
        openIsDemo: list.profiles.some((p) => p.demo && p.id === list.current),
        logLines: readLogTail(LOG_LINES),
      });
      return { text: kept };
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
 * and those marked "card bill?" that nothing matched, so a report shows
 * whether card payments are being double counted.
 */
function cardBillLine(db: Db): string {
  const one = (sql: string): number => (db.prepare(sql).get() as { n: number }).n;
  const matched = one(
    `SELECT COUNT(*) AS n FROM transactions t JOIN accounts a ON a.id = t.card_bill_account_id
     WHERE t.trashed_at IS NULL AND t.gone_at IS NULL AND t.internal = 1 AND a.kind = 'card'`,
  );
  const unmatched = one(
    "SELECT COUNT(*) AS n FROM transactions WHERE trashed_at IS NULL AND gone_at IS NULL AND possible_card_bill = 1",
  );
  // Of those, how many have a card purchase of the same amount anywhere: many means the days do
  // not line up; none means that card's purchases are not synced.
  const sameAmount = one(
    `SELECT COUNT(*) AS n FROM transactions t
     WHERE t.trashed_at IS NULL AND t.gone_at IS NULL AND t.possible_card_bill = 1 AND EXISTS (
       SELECT 1 FROM transactions c JOIN accounts a ON a.id = c.account_id
       WHERE a.kind = 'card' AND c.amount = t.amount AND c.trashed_at IS NULL AND c.gone_at IS NULL)`,
  );
  const cards = one("SELECT COUNT(*) AS n FROM accounts WHERE kind = 'card'");
  return `Card bills: ${matched} matched to a card, ${unmatched} marked "card bill?" (not matched, ${sameAmount} with a same-amount card purchase), ${cards} cards synced`;
}
