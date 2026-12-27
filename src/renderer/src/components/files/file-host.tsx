// What holds for every screen (spec 56): the start screen instead of the app
// when no file is open, the File keys, the Start new and Open recent windows,
// and the notices main asks to say once.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ERROR_MESSAGES } from "@shared/errors";
import type { FileNotice, FileState } from "@shared/types";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { hashParam } from "@/lib/shot";
import { useShortcuts } from "@/lib/use-shortcuts";
import { savedFileToast } from "@/components/common/saved-file-toast";
import { pressUpdateButton } from "@/components/layout/update-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { FileWindowsContext, openFromKey, openRecent, removeRecent, saveCopy, type FileWindows } from "./file-actions";
import { NewFileDialog } from "./new-file-dialog";
import { RecentList } from "./recent-list";
import { StartScreen } from "./start-screen";
import { useFileEvents, useFileState } from "./use-file";

/** A toast sent before the toaster listens on a fresh page is lost. */
const TOAST_WAIT = 400;

export function FileHost({ children }: { children: ReactNode }) {
  useFileEvents();
  const { data: state, isError } = useFileState();
  // Screenshot aids: `?shot=new-file` and `?shot=recent` open their windows.
  const [newName, setNewName] = useState<string | null>(hashParam("shot") === "new-file" ? "My_Expenses" : null);
  const [recentOpen, setRecentOpen] = useState(hashParam("shot") === "recent");
  // The start screen over an open file, for the data from before (spec 57).
  const [atStart, setAtStart] = useState(false);

  const windows = useMemo<FileWindows>(
    () => ({
      startNew: () => {
        call("file:chooseNew", undefined)
          .then((chosen) => chosen && setNewName(chosen.name))
          .catch((e: unknown) => showFailure(e, s.file.failed.startNew));
      },
      showRecent: () => setRecentOpen(true),
      showStart: () => setAtStart(true),
    }),
    [],
  );

  const open = state?.open ?? null;
  useShortcuts({
    fileOpen: openFromKey,
    fileNew: windows.startNew,
    // On the start screen the sidebar is not there to hear U.
    ...((!open || atStart) && { update: pressUpdateButton }),
    ...(open && { fileSaveCopy: () => void saveCopy() }),
  });

  useEffect(() => {
    document.title = open ? `${open.demo ? s.file.demoName : open.name} - CoinLeak` : "CoinLeak";
  }, [open]);

  useNotices(state?.notices);

  const back = open && atStart ? { name: open.demo ? s.file.demoCopy : open.name, go: () => setAtStart(false) } : undefined;

  return (
    <FileWindowsContext.Provider value={windows}>
      {/* A failed state read still shows the app, whose screens say what is wrong. */}
      {state ? (
        open && !back ? (
          children
        ) : (
          <StartScreen recent={state.recent} oldProfiles={state.oldProfiles} back={back} />
        )
      ) : isError ? (
        children
      ) : null}
      {newName !== null && <NewFileDialog name={newName} onClose={() => setNewName(null)} />}
      {recentOpen && state && <RecentDialog recent={state.recent} onClose={() => setRecentOpen(false)} />}
    </FileWindowsContext.Provider>
  );
}

/** Says each notice once in a toast, then tells main it was said. */
function useNotices(notices: FileNotice[] | undefined): void {
  useEffect(() => {
    if (!notices?.length) return;
    const id = setTimeout(() => {
      for (const notice of notices) {
        say(notice);
        dismiss(notice.kind);
      }
    }, TOAST_WAIT);
    return () => clearTimeout(id);
  }, [notices]);
}

function say(notice: FileNotice): void {
  if (notice.kind === "savedAs") savedFileToast(s.file.savedAs(notice.name), undefined, 12_000);
  if (notice.kind === "updated") toast.success(s.file.updated);
  if (notice.kind === "keptCopy") toast.success(s.file.keptCopy(notice.name), { duration: 12_000 });
  if (notice.kind === "openFailed") toast.error(ERROR_MESSAGES[notice.code], { duration: 12_000 });
  if (notice.kind === "created") {
    const c = s.restoreChoice;
    const { uncategorized } = notice.brought;
    const description = uncategorized ? `${c.uncategorized(uncategorized)} ${c.syncOnce}` : c.syncOnce;
    toast.success(c.done(notice.brought), { description, duration: 12_000 });
  }
}

function dismiss(kind: FileNotice["kind"]): void {
  call("file:dismissNotice", { kind }).catch(() => undefined);
}

function RecentDialog({ recent, onClose }: { recent: FileState["recent"]; onClose: () => void }) {
  const r = s.file.recent;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg p-7">
        <DialogTitle>{r.title}</DialogTitle>
        <div className="mt-5 min-h-0 overflow-y-auto">
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">{r.empty}</p>
          ) : (
            <RecentList
              files={recent}
              onOpen={(index) => {
                onClose();
                openRecent(index);
              }}
              onRemove={removeRecent}
            />
          )}
        </div>
        <div className="mt-6 flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            {s.file.close}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

