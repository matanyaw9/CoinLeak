// The message after a file is saved (backup, CSV, report): "Show in folder"
// opens the computer's file manager at the file, and so does a click anywhere
// on the message (like Show it after adding cash, F114). After Save a copy it
// also has Open, and Ctrl+O opens the copy while the message shows.

import { toast } from "sonner";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { isMac, keyFor } from "@/lib/shortcuts";
import { KeyHint } from "./key-hint";

const TOAST_CLASS = "saved-file-toast";
/** One id, so a second copy's message replaces the first: Open is always the last copy. */
const COPY_TOAST = "saved-copy";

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

/** Stays longer than most: there are two things to choose from. */
export function savedCopyToast(title: string, fileName: string, open: () => void, duration = 12_000): void {
  listenOnce();
  toast.success(title, {
    id: COPY_TOAST,
    description: fileName,
    duration,
    // Two buttons do not fit beside the text, so they go under it.
    className: `${TOAST_CLASS} cursor-pointer !flex-wrap [&>[data-content]]:!basis-4/5 [&>[data-cancel]]:!ms-auto [&>[data-action]]:!ms-0`,
    cancel: { label: s.backup.showInFolder, onClick: showInFolder },
    action: {
      label: (
        <>
          {s.backup.openCopy}
          <KeyHint keys={keyFor("fileOpen", isMac())} className="ms-1.5 border-background/30 text-background/75" />
        </>
      ),
      onClick: open,
    },
  });
}

export const copyToastShown = (): boolean => toast.getToasts().some((t) => t.id === COPY_TOAST);
