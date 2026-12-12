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
import { pressUpdateButton } from "@/components/layout/update-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FileWindowsContext, openFile, openRecent, removeRecent, saveCopy, showInFolder, type FileWindows } from "./file-actions";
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
  const [newName, setNewName] = useState<string | null>(hashParam("shot") === "new-file" ? "My money" : null);
  const [recentOpen, setRecentOpen] = useState(hashParam("shot") === "recent");

  const windows = useMemo<FileWindows>(
    () => ({
      startNew: () => {
        call("file:chooseNew", undefined)
          .then((chosen) => chosen && setNewName(chosen.name))
          .catch((e: unknown) => showFailure(e, s.file.failed.startNew));
      },
      showRecent: () => setRecentOpen(true),
    }),
    [],
  );

  const open = state?.open ?? null;
  useShortcuts({
    fileOpen: openFile,
    fileNew: windows.startNew,
    // With no file open the sidebar is not there to hear U.
    ...(!open && { update: pressUpdateButton }),
    ...(open && { fileSaveCopy: () => void saveCopy() }),
  });

  useEffect(() => {
    document.title = open ? `${open.demo ? s.file.demoName : open.name} - CoinLeak` : "CoinLeak";
  }, [open]);

  useNotices(state?.notices);
  const moved = state?.notices.find((notice) => notice.kind === "moved");

  return (
    <FileWindowsContext.Provider value={windows}>
      {/* A failed state read still shows the app, whose screens say what is wrong. */}
      {state ? state.open ? children : <StartScreen recent={state.recent} /> : isError ? children : null}
      {newName !== null && <NewFileDialog name={newName} onClose={() => setNewName(null)} />}
      {recentOpen && state && <RecentDialog recent={state.recent} onClose={() => setRecentOpen(false)} />}
      {moved && <MovedDialog notice={moved} hasFile={open !== null && !open.demo} />}
    </FileWindowsContext.Provider>
  );
}

/** Says each notice once in a toast, then tells main it was said. The move message is a window of its own. */
function useNotices(notices: FileNotice[] | undefined): void {
  useEffect(() => {
    const toSay = notices?.filter((notice) => notice.kind !== "moved") ?? [];
    if (toSay.length === 0) return;
    const id = setTimeout(() => {
      for (const notice of toSay) {
        say(notice);
        dismiss(notice.kind);
      }
    }, TOAST_WAIT);
    return () => clearTimeout(id);
  }, [notices]);
}

function say(notice: FileNotice): void {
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

/** Said once after profiles became files. OK and Esc dismiss it. */
function MovedDialog({ notice, hasFile }: { notice: Extract<FileNotice, { kind: "moved" }>; hasFile: boolean }) {
  const m = s.file.moved;
  const done = () => dismiss("moved");
  return (
    <Dialog open onOpenChange={(open) => !open && done()}>
      <DialogContent className="max-w-md p-7">
        <DialogTitle>{notice.moved > 0 ? m.title : m.failedTitle}</DialogTitle>
        <DialogDescription className="mt-3 leading-relaxed">{notice.moved > 0 && m.body}</DialogDescription>
        {notice.failed.length > 0 && (
          <p className="mt-3 text-sm leading-relaxed text-destructive">{m.failed(notice.failed.join(", "))}</p>
        )}
        {notice.moved > 0 && <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{s.file.safety}</p>}
        <div className="mt-6 flex justify-end gap-2">
          {notice.moved > 0 && hasFile && (
            <Button variant="outline" onClick={showInFolder}>
              {s.file.showInFolder}
            </Button>
          )}
          <Button onClick={done}>{m.ok}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
