// The file channels (spec 56) and CSV export (spec 39): the native save and
// open dialogs, and what each one hands to documents.ts. The window never
// sends a path: main asks the user and keeps it. Logs hold counts only.

import { randomBytes } from "node:crypto";
import { realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { app, BrowserWindow, dialog, type FileFilter, type OpenDialogOptions, type SaveDialogOptions } from "electron";
import { exportTransactionsCsv, israelToday } from "@core/ledger";
import { CodedError } from "@shared/errors";
import type { RestoreKeep } from "@shared/types";
import { nameOf, type Documents, type NewFileContent } from "./documents";
import type { Handlers } from "./ipc";
import { logEvent } from "./log";
import { rememberSaved, showInFolder } from "./saved-file";

export type SaveKind = "file" | "csv" | "report";

/** The native dialogs. The app uses Electron's; tests pass fakes. */
export interface FileDialogs {
  /** Where to save, or null when the user cancels. The dialog starts in Documents. */
  save(kind: SaveKind, defaultName: string, title?: string): Promise<string | null>;
  /** The CoinLeak file to read, or null when the user cancels. */
  openFile(): Promise<string | null>;
}

const EXTENSION: Record<SaveKind, string> = { file: "coinleak", csv: "csv", report: "txt" };
const FILTER_NAME: Record<SaveKind, string> = { file: "CoinLeak file", csv: "CSV for Excel", report: "Troubleshooting report" };
const filter = (kind: SaveKind): FileFilter => ({ name: FILTER_NAME[kind], extensions: [EXTENSION[kind]] });

export const electronDialogs: FileDialogs = {
  async save(kind, defaultName, title) {
    const options: SaveDialogOptions = {
      title,
      defaultPath: join(app.getPath("documents"), defaultName),
      filters: [filter(kind)],
      properties: ["showOverwriteConfirmation", "createDirectory"],
    };
    const win = BrowserWindow.getFocusedWindow();
    const { canceled, filePath } = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (canceled || !filePath) return null;
    // Linux does not add the extension the filter shows.
    return extname(filePath) === "" ? `${filePath}.${EXTENSION[kind]}` : filePath;
  },
  async openFile() {
    const options: OpenDialogOptions = {
      defaultPath: app.getPath("documents"),
      filters: [filter("file"), { name: "All files", extensions: ["*"] }],
      properties: ["openFile"],
    };
    const win = BrowserWindow.getFocusedWindow();
    const { canceled, filePaths } = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return canceled ? null : (filePaths[0] ?? null);
  },
};

export interface FileHandlerDeps {
  dataDir: string;
  dialogs: FileDialogs;
  documents: Documents;
  isSyncing(): boolean;
  now(): Date;
  /** Shows a file in the file manager; Electron's unless a test passes a fake. */
  revealFile?: (path: string) => void;
}

/** `file:saveOldProfile` (spec 57) is answered in handlers.ts. */
type FileChannel = Exclude<Extract<keyof Handlers, `file:${string}` | "backup:exportCsv">, "file:saveOldProfile">;

export function fileHandlers(deps: FileHandlerDeps): Pick<Handlers, FileChannel> {
  const { dataDir, dialogs, documents } = deps;
  /** Where Start new will write, chosen in its first step. */
  let chosen: string | null = null;
  /** The copy saved last, for the Open button on its message. */
  let copy: string | null = null;
  // A sync may start while a dialog is open; documents refuses then too.
  const refuseWhileSyncing = (): void => {
    if (deps.isSyncing()) throw new CodedError("SYNC_IN_PROGRESS");
  };
  const openName = (): string => {
    const path = documents.path();
    return path ? nameOf(path) : "";
  };
  return {
    "file:state": () => documents.state(),
    "file:open": async () => {
      refuseWhileSyncing();
      const path = await dialogs.openFile();
      if (path) documents.open(path);
      return null;
    },
    "file:openRecent": (args) => {
      documents.openRecent(checkIndex(args));
      return null;
    },
    "file:removeRecent": (args) => {
      documents.removeRecent(checkIndex(args));
      return null;
    },
    "file:chooseNew": async () => {
      refuseWhileSyncing();
      const path = await dialogs.save("file", NEW_FILE_NAME);
      if (!path) return null;
      refuseDataFolder(dataDir, path);
      chosen = path;
      return { name: nameOf(path) };
    },
    "file:startNew": async (args) => {
      const request = checkContent(args);
      refuseWhileSyncing();
      if (chosen === null) throw new CodedError("BAD_REQUEST");
      let content: NewFileContent;
      if (request.from === "file") {
        const source = await dialogs.openFile();
        if (!source) return false;
        content = { from: "file", source, keep: request.keep };
      } else {
        content = { from: request.from };
      }
      documents.startNew(chosen, content);
      chosen = null;
      return true;
    },
    "file:tryDemo": () => {
      documents.openDemo();
      return null;
    },
    "file:saveCopy": async () => {
      documents.getDb();
      const day = israelToday(deps.now()).split("-").reverse().join("-");
      const path = await dialogs.save("file", `${openName() || "CoinLeak demo"} copy ${day}.coinleak`);
      if (!path) return null;
      refuseDataFolder(dataDir, path);
      const { transactions } = documents.saveCopy(path);
      rememberSaved(path);
      copy = path;
      logEvent("backup", "saved", { transactions });
      return { fileName: basename(path), transactions };
    },
    "file:openCopy": () => {
      refuseWhileSyncing();
      if (copy === null) throw new CodedError("BAD_REQUEST");
      documents.open(copy);
      return null;
    },
    "file:showInFolder": () => {
      const path = documents.path();
      if (!path) throw new CodedError("BAD_REQUEST");
      showInFolder(path, deps.revealFile);
      return null;
    },
    "file:resolveConflict": (args) => {
      if (args?.use !== "theirs" && args?.use !== "mine") throw new CodedError("BAD_REQUEST");
      documents.resolve(args.use);
      return null;
    },
    "file:dismissNotice": (args) => {
      documents.dismissNotice(args.kind);
      return null;
    },
    "backup:exportCsv": async () => {
      documents.getDb();
      const name = defaultName("CoinLeak transactions", openName(), israelToday(deps.now()), "csv");
      const path = await dialogs.save("csv", name);
      if (!path) return null;
      refuseDataFolder(dataDir, path);
      const { text, rows } = exportTransactionsCsv(documents.getDb());
      writeWholeFile(path, text);
      rememberSaved(path);
      logEvent("backup", "exported", { rows });
      return { fileName: basename(path), transactions: rows };
    },
  };
}

function checkIndex(args: unknown): number {
  const index = (args as { index?: unknown } | null | undefined)?.index;
  if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0) throw new CodedError("BAD_REQUEST");
  return index;
}

/** How to start a new file; from another file, what to keep too. */
function checkContent(args: unknown): { from: "empty" | "demo" } | { from: "file"; keep: RestoreKeep } {
  const { from, keep } = (args ?? {}) as { from?: unknown; keep?: unknown };
  if (from === "empty" || from === "demo") return { from };
  if (from === "file") return { from, keep: checkKeep(keep) };
  throw new CodedError("BAD_REQUEST");
}

/** Three yes or no answers, at least one yes, and never rules without their categories. */
function checkKeep(args: unknown): RestoreKeep {
  const { transactions, categories, rules } = (args ?? {}) as Partial<Record<keyof RestoreKeep, unknown>>;
  if (typeof transactions !== "boolean" || typeof categories !== "boolean" || typeof rules !== "boolean") {
    throw new CodedError("BAD_REQUEST");
  }
  if (!transactions && !categories && !rules) throw new CodedError("BAD_REQUEST");
  // Rules point at categories.
  if (rules && !categories) throw new CodedError("BAD_REQUEST");
  return { transactions, categories, rules };
}

/** The name a new file is offered under (owner, 2026-12-13). */
export const NEW_FILE_NAME = "My_Expenses.coinleak";

/** "CoinLeak transactions Home 2026-11-25.csv", without characters a file name cannot hold. */
export function defaultName(what: string, name: string, day: string, extension: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${what} ${safe === "" ? "" : `${safe} `}${day}.${extension}`;
}

/** Nothing is saved into the data folder, where a file could replace a working copy. */
export function refuseDataFolder(dataDir: string, path: string): void {
  const data = realFolder(dataDir);
  const folder = realFolder(dirname(path));
  if (folder === data || folder === realFolder(join(dataDir, "working"))) throw new CodedError("FILE_NOT_SAVED");
}

function realFolder(dir: string): string {
  try {
    return realpathSync.native(dir);
  } catch {
    return resolve(dir);
  }
}

/** Writes a temp file next to `path`, then renames it into place, so a failed save never leaves half a file. */
export function writeWholeFile(path: string, text: string): void {
  const temp = join(dirname(path), `.${basename(path)}.${randomBytes(6).toString("hex")}.tmp`);
  try {
    writeFileSync(temp, text, { mode: 0o600 });
    renameSync(temp, path);
  } catch {
    rmSync(temp, { force: true });
    throw new CodedError("FILE_NOT_SAVED");
  }
}
