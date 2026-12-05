// The only errors that ever cross from main to the window. Messages are
// fixed text written by us, never text from a bank, a library or the OS.

export const ERROR_MESSAGES = {
  NOT_IMPLEMENTED: "This part of the app is not built yet.",
  BAD_REQUEST: "The app sent an invalid request.",
  FORBIDDEN: "Request refused.",
  LOGIN_TIMEOUT: "The bank login was not completed in time.",
  LOGIN_CANCELLED: "The sync was cancelled or the bank window was closed.",
  BANK_CHANGED: "The bank website changed. An app update is needed.",
  BANK_ERROR: "The bank did not return your transactions. Try again later.",
  NETWORK: "Could not reach the bank. Check your internet connection.",
  BLOCKED_REQUEST: "Sync stopped: the bank page tried to contact an unexpected site.",
  BROWSER_MISSING: "Syncing needs Google Chrome or Microsoft Edge, and neither was found on this computer. Install Chrome (free), then sync again.",
  BROWSER_WONT_START: "The browser used for syncing would not start. Restart the computer and try again; if it keeps happening, send a troubleshooting report.",
  SYNC_IN_PROGRESS: "A sync is already running.",
  DATABASE: "Could not read or write your data file.",
  UNKNOWN: "Something went wrong.",
  // spec 39: backup, restore and CSV export
  BACKUP_NOT_COINLEAK: "This is not a CoinLeak backup.",
  BACKUP_TOO_NEW: "This backup is from a newer CoinLeak. Update the app first.",
  BACKUP_DAMAGED: "The backup file is damaged.",
  FILE_NOT_SAVED: "Could not save the file there. Try another folder.",
  FILE_NOT_READ: "Could not read that file.",
  // spec 51: in-app updates
  UPDATE_FAILED: "Could not get the update. Try again later, or download it from the Releases page.",
  // spec 46 B: two profiles never share a name
  PROFILE_NAME_TAKEN: "Another profile already has this name.",
} as const;

export type ErrorCode = keyof typeof ERROR_MESSAGES;

export interface AppError {
  code: ErrorCode;
  message: string;
}

/** Throw this inside main or core to send a known code to the window. */
export class CodedError extends Error {
  constructor(public readonly code: ErrorCode) {
    super(code);
    this.name = "CodedError";
  }
}

export function toAppError(e: unknown): AppError {
  const code: ErrorCode = e instanceof CodedError ? e.code : "UNKNOWN";
  return { code, message: ERROR_MESSAGES[code] };
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: AppError };
