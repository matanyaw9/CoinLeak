// Syncing a provider: download with self-login, save to the ledger, and report
// each stage to the window. Different providers can sync at the same time
// (spec 63); saving is one synchronous transaction, so two never mix.

import { CodedError } from "@shared/errors";
import { isEnabledProvider } from "@shared/providers";
import type { ProviderId, ScrapedAccount, SyncMode, SyncProgress, SyncResult, SyncStage } from "@shared/types";
import type { Db } from "@core/db";
import type { IngestOptions } from "@core/ledger";
import { logEvent } from "./log";
import type { SyncDownload, SyncOptions } from "./sync";
import { planSync } from "./sync-range";

export interface SyncServiceDeps {
  /** The open file's working database at the moment of saving (spec 56). */
  getDb(): Db;
  runSync(provider: ProviderId, options: SyncOptions): Promise<SyncDownload>;
  ingest(db: Db, accounts: ScrapedAccount[], options: IngestOptions): SyncResult;
  emit(progress: SyncProgress): void;
  now?: () => Date;
}

export interface SyncService {
  /** `mode` defaults to quick (spec 32); anything else but full is refused. */
  start(provider: ProviderId, mode?: SyncMode): Promise<SyncResult>;
  /** Stops one provider's sync; the others go on. */
  cancel(provider: ProviderId): void;
  /** True while any sync downloads or saves; opening another file waits for them all. */
  isRunning(): boolean;
}

/** What quitting the app needs from the sync service. */
export interface StoppableSync {
  isRunning(): boolean;
  /** Stops every running sync. */
  cancelAll(): void;
  /** Resolves once every running sync has ended and cleaned up; at once when none runs. */
  whenStopped(): Promise<void>;
}

/** The longest a quit waits for the sync browser to close and its profile to go. */
export const QUIT_WAIT_MS = 20_000;

/**
 * The app's `before-quit` listener (spec 44 C). Quitting during a sync would
 * leave the bank session's browser profile on disk, so the first quit is held
 * back: cancel, wait for the sync to end, then `quit` again. A second quit
 * while waiting goes through at once.
 */
export function quitAfterSync(
  sync: StoppableSync,
  quit: () => void,
  maxWaitMs = QUIT_WAIT_MS,
): (event: { preventDefault(): void }) => void {
  let waiting = false;
  return (event) => {
    if (waiting || !sync.isRunning()) return;
    waiting = true;
    event.preventDefault();
    sync.cancelAll();
    const tooLong = new Promise<void>((resolve) => setTimeout(resolve, maxWaitMs));
    void Promise.race([sync.whenStopped(), tooLong]).then(quit);
  };
}

export function createSyncService(deps: SyncServiceDeps): SyncService & StoppableSync {
  const running = new Map<ProviderId, { controller: AbortController; ended: Promise<void> }>();
  const now = deps.now ?? (() => new Date());

  return {
    async start(provider, mode = "quick") {
      // Only providers self-login can sync (spec 08); anything else from the window is refused.
      if (!isEnabledProvider(provider)) throw new CodedError("BAD_REQUEST");
      if (running.has(provider)) throw new CodedError("SYNC_IN_PROGRESS");
      // How far back to go: the open file's syncFrom (spec 23), quick or full (spec 32).
      const { startDate, scope } = planSync(deps.getDb(), provider, mode, now());
      let lastStage: SyncStage | undefined;
      let blocked: Record<string, number> = {};
      const stage = (s: SyncStage): void => {
        lastStage = s;
        deps.emit({ provider, stage: s, scope });
      };
      const controller = new AbortController();
      let markEnded = (): void => {};
      const ended = new Promise<void>((resolve) => {
        markEnded = resolve;
      });
      running.set(provider, { controller, ended });
      try {
        const download = await deps.runSync(provider, {
          signal: controller.signal,
          onProgress: stage,
          startDate,
          onReport: (report) => {
            blocked = report.blockedHosts;
          },
        });
        const { accounts, since } = download;
        stage("saving");
        const savingAt = Date.now();
        const judgePending = trustsPending(provider, accounts);
        const result = deps.ingest(deps.getDb(), accounts, { now: now(), provider, since, judgePending });
        stage("done");
        // Fixed words and numbers only: never row text or amounts in the log.
        logEvent("sync", "timing", {
          provider,
          mode: scope.mode,
          loginMs: download.timings.loginMs,
          downloadMs: download.timings.downloadMs,
          saveMs: Date.now() - savingAt,
          accounts: result.accounts,
          rows: accounts.reduce((n, a) => n + a.transactions.length, 0),
        });
        return result;
      } catch (e) {
        const code = e instanceof CodedError ? e.code : "DATABASE";
        logEvent("sync", "failed", { provider, stage: lastStage, code });
        logBlockedHosts(provider, blocked);
        stage("failed");
        throw e instanceof CodedError ? e : new CodedError("DATABASE");
      } finally {
        running.delete(provider);
        markEnded();
      }
    },
    cancel(provider) {
      running.get(provider)?.controller.abort();
    },
    cancelAll() {
      for (const { controller } of running.values()) controller.abort();
    },
    isRunning() {
      return running.size > 0;
    },
    async whenStopped() {
      await Promise.all([...running.values()].map((r) => r.ended));
    },
  };
}

/**
 * Whether the download's pending rows can be judged complete. When Cal's
 * pending request fails the library just returns no pending rows
 * (visa-cal.js L366-372), which would turn every stored Cal pending row gone.
 */
function trustsPending(provider: ProviderId, accounts: ScrapedAccount[]): boolean {
  return provider !== "visaCal" || accounts.some((a) => a.transactions.some((t) => t.status === "pending"));
}

/** The most blocked hosts first, 10 at most: on a failed sync they show what the bank page wanted (a user report). */
export function logBlockedHosts(provider: ProviderId, blocked: Record<string, number>): void {
  const top = Object.entries(blocked)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10);
  for (const [host, n] of top) logEvent("sync", "blocked_host", { provider, host, n });
}
