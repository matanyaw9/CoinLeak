// What the File menu, the start screen, Settings and the File keys can do
// (spec 56). Main shows the dialogs and keeps every path; a failure is said
// with its fixed message.

import { createContext, useContext } from "react";
import type { Args, Channel } from "@shared/ipc";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { copyToastShown, savedCopyToast, savedFileToast } from "@/components/common/saved-file-toast";

const failed = s.file.failed;

function run<C extends Channel>(channel: C, args: Args<C>, what: string): void {
  call(channel, args).catch((e: unknown) => showFailure(e, what));
}

export const openFile = () => run("file:open", undefined, failed.open);
const openCopy = () => run("file:openCopy", undefined, failed.open);
/** Ctrl+O: the copy just saved while its message shows, else the Open dialog. */
export const openFromKey = () => (copyToastShown() ? openCopy() : openFile());
export const openRecent = (index: number) => run("file:openRecent", { index }, failed.open);
export const removeRecent = (index: number) => run("file:removeRecent", { index }, failed.recent);
export const tryDemo = () => run("file:tryDemo", undefined, failed.demo);
export const showInFolder = () => run("file:showInFolder", undefined, s.backup.showInFolderFailed);
export const resolveConflict = (use: "theirs" | "mine") => run("file:resolveConflict", { use }, failed.resolve);
/** Spec 57. The window starts over on the saved file, so main says "Saved as" as a notice. */
export const saveOldProfile = (id: string) => run("file:saveOldProfile", { id }, failed.saveOld);

export async function saveCopy(): Promise<void> {
  try {
    const saved = await call("file:saveCopy", undefined);
    if (saved) savedCopyToast(s.file.copySaved(saved.transactions), saved.fileName, openCopy);
  } catch (e) {
    showFailure(e, failed.saveCopy);
  }
}

export async function exportCsv(): Promise<void> {
  try {
    const saved = await call("backup:exportCsv", undefined);
    if (saved) savedFileToast(s.backup.exported(saved.transactions), saved.fileName);
  } catch (e) {
    showFailure(e, s.backup.failedCsv);
  }
}

/** The actions that open a window of their own, which the file host holds. */
export interface FileWindows {
  startNew(): void;
  showRecent(): void;
  /** The start screen over the open file, for the data from before (spec 57). */
  showStart(): void;
}

export const FileWindowsContext = createContext<FileWindows | null>(null);

export function useFileWindows(): FileWindows {
  const windows = useContext(FileWindowsContext);
  if (!windows) throw new Error("useFileWindows outside FileHost");
  return windows;
}
