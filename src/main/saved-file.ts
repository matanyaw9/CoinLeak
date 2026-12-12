// The file the user saved last (a backup, the CSV or a report), so the window
// can ask to show it in the computer's file manager. The window never sends a
// path: it can only ask for this one.

import { shell } from "electron";
import { CodedError } from "@shared/errors";

let lastSaved: string | null = null;

export function rememberSaved(path: string): void {
  lastSaved = path;
}

/** Opens the file manager at the saved file, selected (Explorer, Finder, or the Linux desktop's own). */
export function showSaved(reveal: (path: string) => void = (path) => shell.showItemInFolder(path)): null {
  if (lastSaved === null) throw new CodedError("BAD_REQUEST");
  reveal(lastSaved);
  return null;
}

/** Tests start from nothing saved. */
export function forgetSaved(): void {
  lastSaved = null;
}
