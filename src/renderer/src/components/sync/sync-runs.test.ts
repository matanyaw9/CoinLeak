import { describe, expect, it } from "vitest";
import type { ProviderId } from "@shared/types";
import { IDLE, elapsedMs, ticking } from "./sync-clock";
import { busyText, runningProviders, withCancel, withFailure, withProgress, withStart, withoutFailure, withoutRun, type SyncRuns } from "./sync-runs";

const clockOf = (runs: SyncRuns, provider: ProviderId) => runs[provider]?.clock ?? IDLE;

const two = withStart(withStart({}, "discount", 1000), "visaCal", 2000);

describe("sync runs (spec 63)", () => {
  it("keeps each provider's stage, scope and clock apart", () => {
    const scope = { mode: "quick", months: 2, from: "2026-01-01" } as const;
    const runs = withProgress(two, { provider: "visaCal", stage: "downloading", scope }, 3000);
    expect(runs.visaCal).toMatchObject({ stage: "downloading", scope });
    expect(runs.discount).toEqual(two.discount);
    expect(elapsedMs(clockOf(runs, "discount"), 5000)).toBe(4000);
    expect(elapsedMs(clockOf(runs, "visaCal"), 5000)).toBe(3000);
  });

  it("cancelling or ending one leaves the other running", () => {
    const cancelled = withCancel(two, "discount", 4000);
    expect(ticking(clockOf(cancelled, "discount"))).toBe(false);
    expect(ticking(clockOf(cancelled, "visaCal"))).toBe(true);
    expect(runningProviders(withoutRun(cancelled, "discount"))).toEqual(["visaCal"]);
  });

  it("ignores progress and cancel for a provider that is not running", () => {
    expect(withProgress({}, { provider: "max", stage: "done" }, 1)).toEqual({});
    expect(withCancel({}, "max", 1)).toEqual({});
  });

  it("says who and what for one sync, and counts for several", () => {
    expect(busyText({})).toBeNull();
    expect(busyText(withStart({}, "visaCal", 0))).toBe("Cal: Opening browser");
    expect(busyText(two)).toBe("Syncing 2");
    expect(busyText(withProgress(two, { provider: "discount", stage: "waiting_for_login" }, 1))).toBe("1 waiting for login");
  });
});

describe("sync failures (spec 71)", () => {
  it("keeps the message of a failed sync, and drops it when that provider syncs again", () => {
    const failed = withFailure({}, "discount", "The bank website changed.", "BANK_CHANGED");
    expect(withFailure(failed, "visaCal", "The sync failed.")).toEqual({
      discount: "The bank website changed.",
      visaCal: "The sync failed.",
    });
    expect(withoutFailure(failed, "discount")).toEqual({});
  });

  it("is not a failure when the user stopped it or the app would not start it", () => {
    for (const code of ["LOGIN_CANCELLED", "SYNC_IN_PROGRESS", "FILE_CONFLICT", "FILE_UPDATED"] as const) {
      expect(withFailure({}, "discount", "x", code), code).toEqual({});
    }
  });
});
