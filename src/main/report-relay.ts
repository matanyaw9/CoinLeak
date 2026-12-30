// Sending a troubleshooting report (spec 71), on the user's click only: one
// POST to the project's relay. The address is fixed at build time, the session
// it goes through can reach nothing else, and the relay's text is never kept.

import { session, type Session } from "electron";
import { logEvent } from "./log";

declare const __COINLEAK_REPORT_URL__: string;
/** From the build env COINLEAK_REPORT_URL (electron.vite.config.ts); empty in local builds and forks, and in tests. */
export const REPORT_URL = typeof __COINLEAK_REPORT_URL__ === "string" ? __COINLEAK_REPORT_URL__ : "";

const TIMEOUT_MS = 20_000;

export interface ReportBody {
  report: string;
  note: string;
  version: string;
}

export interface Relay {
  /** Empty: this build cannot send. */
  url: string;
  fetch(url: string, init: RequestInit): Promise<Response>;
}

/** Only an https address counts as set up. */
export function canSend(url: string): boolean {
  return URL.canParse(url) && new URL(url).protocol === "https:";
}

/** Why a send failed: the HTTP status when the relay answered, never its text. */
export class RelayError extends Error {
  constructor(public readonly status?: number) {
    super("relay");
    this.name = "RelayError";
  }
}

/** Posts the report and returns its number. Throws RelayError, or the fetch's own error. */
export async function postReport(relay: Relay, body: ReportBody, timeoutMs = TIMEOUT_MS): Promise<number> {
  const signal = AbortSignal.timeout(timeoutMs);
  // Also covers an answer whose body never ends.
  const tooLong = new Promise<never>((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new RelayError()), { once: true });
  });
  const exchange = async (): Promise<number> => {
    const response = await relay.fetch(relay.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      // A redirect would be another address.
      redirect: "error",
      credentials: "omit",
      signal,
    });
    if (!response.ok) throw new RelayError(response.status);
    const answer = (await response.json()) as { id?: unknown } | null;
    const id = answer?.id;
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) throw new RelayError(response.status);
    return id;
  };
  return Promise.race([exchange(), tooLong]);
}

/** Denies every permission, and lets through the one relay address and nothing else. */
export function lockRelaySession(ses: Pick<Session, "setPermissionRequestHandler" | "setPermissionCheckHandler" | "webRequest">, url: string): void {
  const only = canSend(url) ? new URL(url).href : null;
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.webRequest.onBeforeRequest((details, callback) => {
    const allowed = details.url === only;
    if (!allowed) logEvent("security", "blocked");
    callback({ cancel: !allowed });
  });
}

/** The real relay: its own in-memory session, made and locked at the first send. */
export function electronRelay(url: string = REPORT_URL): Relay {
  let locked: Session | undefined;
  return {
    url,
    fetch: (to, init) => {
      if (!locked) {
        locked = session.fromPartition("report-relay", { cache: false });
        lockRelaySession(locked, url);
      }
      return locked.fetch(to, init);
    },
  };
}
