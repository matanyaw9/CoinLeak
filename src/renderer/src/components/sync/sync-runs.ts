// The syncs running now, by provider (spec 63): each has its own stage, scope
// and clock. Pure, so it is easy to test; lib/sync.tsx holds the state.

import type { ErrorCode } from "@shared/errors";
import type { ProviderId, SyncProgress, SyncScope, SyncStage } from "@shared/types";
import { s } from "@/strings";
import { IDLE, onClock, type SyncClock } from "./sync-clock";

export interface SyncRun {
  stage: SyncStage;
  /** What it downloads, quick or full (spec 32); null until main says. */
  scope: SyncScope | null;
  /** When it started and stopped (spec 18). */
  clock: SyncClock;
}

export type SyncRuns = Partial<Record<ProviderId, SyncRun>>;

export const runningProviders = (runs: SyncRuns): ProviderId[] => Object.keys(runs) as ProviderId[];

export function withStart(runs: SyncRuns, provider: ProviderId, at: number): SyncRuns {
  return { ...runs, [provider]: { stage: "opening_browser", scope: null, clock: onClock(IDLE, { type: "start", at }) } };
}

/** A stage from main. One for a sync this window did not start is ignored. */
export function withProgress(runs: SyncRuns, progress: SyncProgress, at: number): SyncRuns {
  const { provider, stage, scope } = progress;
  const run = runs[provider];
  if (!run) return runs;
  const clock = onClock(run.clock, { type: "stage", stage, at });
  return { ...runs, [provider]: { stage, scope: scope ?? run.scope, clock } };
}

export function withCancel(runs: SyncRuns, provider: ProviderId, at: number): SyncRuns {
  const run = runs[provider];
  return run ? { ...runs, [provider]: { ...run, clock: onClock(run.clock, { type: "cancel", at }) } } : runs;
}

export function withoutRun(runs: SyncRuns, provider: ProviderId): SyncRuns {
  return Object.fromEntries(Object.entries(runs).filter(([id]) => id !== provider));
}

/** The Sync button's words: "Cal: Downloading", or for several "2 waiting for login" and then "Syncing 3". */
export function busyText(runs: SyncRuns): string | null {
  const [first, ...rest] = runningProviders(runs);
  const run = first && runs[first];
  if (!run) return null;
  if (rest.length === 0) return s.syncLive.button(s.providers[first].short, s.sync.stageShort[run.stage]);
  const waiting = Object.values(runs).filter((r) => r.stage === "waiting_for_login").length;
  return waiting > 0 ? s.syncAll.waiting(waiting) : s.syncAll.running(rest.length + 1);
}

/** Why each provider's last sync failed, for its row's line and Send report (spec 71). */
export type SyncFailures = Partial<Record<ProviderId, string>>;

/** Not the bank failing: the user stopped it, or the app would not start it. */
const NOT_A_FAILURE: readonly ErrorCode[] = ["LOGIN_CANCELLED", "SYNC_IN_PROGRESS", "FILE_CONFLICT", "FILE_UPDATED"];

/** `code` is missing when the app gave no coded reason. */
export function withFailure(failures: SyncFailures, provider: ProviderId, message: string, code?: ErrorCode): SyncFailures {
  return code && NOT_A_FAILURE.includes(code) ? failures : { ...failures, [provider]: message };
}

export function withoutFailure(failures: SyncFailures, provider: ProviderId): SyncFailures {
  return Object.fromEntries(Object.entries(failures).filter(([id]) => id !== provider));
}
