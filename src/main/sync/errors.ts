// Turns every library outcome and thrown error into one of our fixed codes.
// Library, browser and bank text is read here only to classify; it never
// goes into an error, a log line or a return value.

import type { ScraperScrapingResult } from "israeli-bank-scrapers";
import type { ScraperErrorTypes } from "israeli-bank-scrapers/lib/scrapers/errors.js";
import { CodedError, type ErrorCode } from "@shared/errors";

// Exhaustive on purpose: a library upgrade that adds an error type fails typecheck here.
const BY_ERROR_TYPE: Record<`${ScraperErrorTypes}`, ErrorCode> = {
  // The library wanted to drive 2FA itself: its flow no longer matches ours.
  TWO_FACTOR_RETRIEVER_MISSING: "BANK_CHANGED",
  // The next three come from the library's own login, which self-login replaces.
  INVALID_PASSWORD: "BANK_ERROR",
  CHANGE_PASSWORD: "BANK_ERROR",
  ACCOUNT_BLOCKED: "BANK_ERROR",
  // Library waits (session data, API answers) that ran out during download.
  TIMEOUT: "BANK_ERROR",
  // Any exception inside the library's download code.
  GENERIC: "BANK_ERROR",
  GENERAL_ERROR: "BANK_ERROR",
};

function isKnownErrorType(t: string): t is keyof typeof BY_ERROR_TYPE {
  return Object.hasOwn(BY_ERROR_TYPE, t);
}

/** The code for a finished library run, or null when it returned data. */
export function codeForResult(result: ScraperScrapingResult): ErrorCode | null {
  if (result.success) return Array.isArray(result.accounts) ? null : "BANK_CHANGED";
  // Behatsdaa's download fails without an error type when the site sends no
  // data (behatsdaa.js L74-79, L93-105, 6.12.2): the site's answer, not ours.
  if (result.errorType === undefined) return "BANK_ERROR";
  return isKnownErrorType(result.errorType) ? BY_ERROR_TYPE[result.errorType] : "UNKNOWN";
}

/** The code for something thrown during our own steps (navigation, waiting). */
export function codeForThrown(e: unknown): ErrorCode {
  if (e instanceof CodedError) return e.code;
  if (!(e instanceof Error)) return "UNKNOWN";
  if (e.message.startsWith("net::ERR_BLOCKED_BY_CLIENT")) return "BLOCKED_REQUEST";
  if (e.message.startsWith("net::ERR_") || e.name === "TimeoutError") return "NETWORK";
  // The library's navigateTo() when the bank answers with an HTTP error status.
  if (e.message.startsWith("Failed to navigate")) return "BANK_ERROR";
  return "UNKNOWN";
}

/** A fresh CodedError: never wraps, chains or copies the original. */
export function toCodedError(e: unknown): CodedError {
  return new CodedError(codeForThrown(e));
}

/** Why the library's download failed, as a fixed word for the log (never its text). Owner's friend, Max, 2026-12-05. */
export const FAILURE_REASONS = [
  "unknown_transaction_type",
  "automation_blocked",
  "request_failed",
  "unexpected_data",
  "timeout",
  "navigation",
  "other",
] as const;
export type FailureReason = (typeof FAILURE_REASONS)[number];

const REASON_PATTERNS: readonly [RegExp, FailureReason][] = [
  // max.js getTransactionType: a payment plan the library has no case for stops the whole download.
  [/^Unknown transaction type/, "unknown_transaction_type"],
  // helpers/fetch.js assertAutomationNotBlocked: HTTP 429 or a bot-detection page.
  [/Automation detected and blocked/, "automation_blocked"],
  [/fetch(Get|Post)WithinPage error|Failed to fetch|NetworkError/, "request_failed"],
  [/JSON|Unexpected token|Cannot read propert|is not a function|is not iterable/, "unexpected_data"],
  [/timeout|timed out/i, "timeout"],
  [/Failed to navigate|net::ERR_/, "navigation"],
];

/** Reads the library's failure only to pick a fixed reason; the text itself goes nowhere. */
export function failureReason(result: { errorType?: string; errorMessage?: string }): FailureReason {
  if (result.errorType === "TIMEOUT") return "timeout";
  const text = typeof result.errorMessage === "string" ? result.errorMessage : "";
  return REASON_PATTERNS.find(([pattern]) => pattern.test(text))?.[1] ?? "other";
}
