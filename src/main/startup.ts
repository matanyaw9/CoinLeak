// Startup must never leave CoinLeak running with no window. A data file that
// will not open still lets the window open: every screen then shows the fixed
// DATABASE message, and Settings can still delete everything.

import { toAppError, type ErrorCode } from "@shared/errors";
import { logEvent } from "./log";

/** Opens the database, or logs only the error code and carries on without one. */
export function openAtStartup(
  open: () => void,
  log: (code: ErrorCode) => void = (code) => logEvent("db", "open_failed", { code }),
): void {
  try {
    open();
  } catch (e) {
    log(toAppError(e).code);
  }
}
