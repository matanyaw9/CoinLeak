// The File menu's entries in order (spec 56), with their keys.

import { s } from "@/strings";
import { keyFor, type ShortcutId } from "@/lib/shortcuts";

export type FileAction = "startNew" | "open" | "recent" | "oldData" | "saveCopy" | "exportCsv" | "showInFolder";

export interface FileMenuEntry {
  action: FileAction;
  label: string;
  keys?: string;
  disabled?: boolean;
  /** A line above it. */
  separated?: boolean;
}

/** The demo has no file to show in a folder. `oldData`: some data from before is not a file yet (spec 57). */
export function fileMenuEntries(demo: boolean, mac: boolean, oldData = false): FileMenuEntry[] {
  const keys = (id: ShortcutId) => keyFor(id, mac);
  return [
    { action: "startNew", label: s.file.startNew, keys: keys("fileNew") },
    { action: "open", label: s.file.open, keys: keys("fileOpen") },
    { action: "recent", label: s.file.openRecent },
    ...(oldData ? [{ action: "oldData" as const, label: s.file.old.menu }] : []),
    { action: "saveCopy", label: s.file.saveCopy, keys: keys("fileSaveCopy"), separated: true },
    { action: "exportCsv", label: s.file.exportCsv },
    { action: "showInFolder", label: s.file.showInFolder, disabled: demo },
  ];
}
