// The message after a file is saved (backup, CSV, report): "Show in folder"
// opens the computer's file manager at the file, and so does a click anywhere
// on the message (like Show it after adding cash, F114).

import { toast } from "sonner";
import { s } from "@/strings";
import { call } from "@/lib/api";

const TOAST_CLASS = "saved-file-toast";

function showInFolder(): void {
  call("files:showSaved", undefined).catch(() => toast.error(s.backup.showInFolderFailed));
}

let listening = false;

/** One listener for every such message: a click on it, not on its buttons, opens the folder. */
function listenOnce(): void {
  if (listening) return;
  listening = true;
  document.addEventListener("click", (e) => {
    const target = e.target as Element | null;
    if (target?.closest(`.${TOAST_CLASS}`) && !target.closest("button")) showInFolder();
  });
}

export function savedFileToast(title: string, description?: string, duration?: number): void {
  listenOnce();
  toast.success(title, {
    description,
    duration,
    className: `${TOAST_CLASS} cursor-pointer`,
    action: { label: s.backup.showInFolder, onClick: showInFolder },
  });
}
