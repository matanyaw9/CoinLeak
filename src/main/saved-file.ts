// Showing a file in the computer's file manager: the one the user saved last
// (a backup, the CSV or a report), or the open CoinLeak file (spec 56). The
// window never sends a path: it can only ask for these.

import { shell } from "electron";
import { CodedError } from "@shared/errors";

let lastSaved: string | null = null;

export function rememberSaved(path: string): void {
  lastSaved = path;
}

/** Opens the file manager at a file, selected (Explorer, Finder, or the Linux desktop's own). */
export function showInFolder(path: string, reveal: (path: string) => void = (p) => shell.showItemInFolder(p)): void {
  reveal(path);
}

export function showSaved(reveal?: (path: string) => void): null {
  if (lastSaved === null) throw new CodedError("BAD_REQUEST");
  showInFolder(lastSaved, reveal);
  return null;
}

/** Tests start from nothing saved. */
export function forgetSaved(): void {
  lastSaved = null;
}
