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
  // spec 39, 56: CoinLeak files and CSV export
  BACKUP_NOT_COINLEAK: "This is not a CoinLeak file.",
  BACKUP_TOO_NEW: "This file is from a newer CoinLeak. Update the app first.",
  BACKUP_DAMAGED: "The file is damaged.",
  FILE_NOT_SAVED: "Could not save the file there. Try another folder.",
  FILE_NOT_READ: "Could not read that file.",
  // spec 65
  FILE_NOT_SPLITWISE: "This is not a Splitwise group export, or it is damaged. Export it again from the Splitwise website.",
  // spec 72: a bank's own file
  IMPORT_FILE_TYPE: "CoinLeak reads .csv and .xlsx files. Open this one in Excel or LibreOffice and save it as .xlsx or .csv.",
  IMPORT_TOO_BIG: "This file is too big: at most 10 MB and 50,000 rows.",
  IMPORT_NO_HEADER: "No table of transactions found: a row of column names with dates and amounts under it.",
  IMPORT_UNREADABLE: "Could not read this file. Open it in Excel or LibreOffice and save it again as .xlsx or .csv.",
  // spec 51: in-app updates
  UPDATE_FAILED: "Could not get the update. Try again later, or download it from the Releases page.",
  // spec 71: send a troubleshooting report
  REPORT_SEND_FAILED: "Could not send. Check the internet connection, or save the report and send it another way.",
  REPORT_NOT_SET_UP: "Sending is not set up in this build.",
  REPORT_TOO_SOON: "Wait a minute before sending again.",
  // spec 56: no sync while the file waits for a choice
  FILE_CONFLICT: "This file was changed on another computer. Choose which version to keep first.",
  FILE_UPDATED: "This file was updated from another computer. Start the sync again.",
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
