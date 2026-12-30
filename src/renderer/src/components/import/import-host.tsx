// The way in to a bank file import (spec 72): the file box, a file dropped
// anywhere on the window, the dialog, and the message after with Undo
// (Ctrl+Z while it shows). A Splitwise export goes to Splitwise's own dialog.
// The file's bytes go to main; its path never leaves the window.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FileUp } from "lucide-react";
import { toast } from "sonner";
import { ERROR_MESSAGES } from "@shared/errors";
import type { BankFileImported } from "@shared/types";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { useAccounts } from "@/lib/hooks";
import { refreshLedger } from "@/lib/query-keys";
import { useShot } from "@/lib/shot";
import { useShortcuts } from "@/lib/use-shortcuts";
import { useSharedFile } from "@/components/accounts/shared-file";
import { ImportDialog, type OpenedBankFile } from "./import-dialog";
import { startForm } from "./mapping-form";
import { SHOT_FILE_NAME, SHOT_FILE_TEXT } from "./import-shot";

const w = s.importFile;
/** Main refuses a bigger file too; this one is not even read. */
const MAX_BYTES = 10 * 1024 * 1024;
const TOAST_MS = 10_000;

const ImportContext = createContext<{ choose: () => void }>({ choose: () => undefined });

/** `choose` opens the system's file window. */
export const useImportFile = () => useContext(ImportContext);

interface Undoable {
  undoId: number;
  toast: string | number;
}

export function ImportHost({ children }: { children: ReactNode }) {
  const accounts = useAccounts().data;
  const splitwise = useSharedFile();
  const openSplitwise = splitwise.openText;
  const chooser = useRef<HTMLInputElement>(null);
  const [opened, setOpened] = useState<OpenedBankFile | null>(null);
  const [open, setOpen] = useState(false);
  const lastKey = useRef(0);

  const openFile = useCallback(
    async (chosen: File | undefined) => {
      if (!chosen) return;
      if (chosen.size > MAX_BYTES) return void toast.error(ERROR_MESSAGES.IMPORT_TOO_BIG);
      try {
        const file = { name: chosen.name, bytes: new Uint8Array(await chosen.arrayBuffer()) };
        const read = await call("import:read", file);
        if (read.kind === "splitwise") return await openSplitwise(chosen.name, await chosen.text());
        setOpened({ key: ++lastKey.current, file, read });
        setOpen(true);
      } catch (e) {
        showFailure(e, w.failed.read);
      }
    },
    [openSplitwise],
  );

  const over = useWindowDrop(openFile);
  const imported = useUndoToast();
  useDemoShot(accounts, (next) => {
    setOpened(next);
    setOpen(true);
  });

  return (
    <ImportContext.Provider value={{ choose: () => chooser.current?.click() }}>
      {children}
      <input
        ref={chooser}
        type="file"
        accept=".csv,.xlsx,.xls"
        tabIndex={-1}
        aria-hidden
        className="hidden"
        onChange={(e) => {
          void openFile(e.target.files?.[0]);
          // Choosing the same file again must ask again.
          e.target.value = "";
        }}
      />
      <ImportDialog opened={opened} accounts={accounts} open={open} onOpenChange={setOpen} onImported={imported} />
      {splitwise.parts}
      {over && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-background/70 p-6 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-primary bg-card px-12 py-9 text-center shadow-lg">
            <FileUp className="mx-auto size-7 text-primary" strokeWidth={1.75} />
            <p className="mt-3 font-heading text-xl tracking-tight">{w.drop}</p>
            <p className="mt-1 text-sm text-muted-foreground">{w.dropHint}</p>
          </div>
        </div>
      )}
    </ImportContext.Provider>
  );
}

/**
 * A file dropped on the window. An area that takes files itself (Splitwise on
 * Finance accounts) has already claimed the event and is left to it. True
 * while a file is held over the window.
 */
function useWindowDrop(onFile: (file: File | undefined) => Promise<void>): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const isFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files") === true;
    // Another window open over the page: a drop is not for us then.
    const busy = () => document.querySelector('[data-slot="dialog-content"]') !== null;
    const move = (e: DragEvent) => {
      if (!isFile(e)) return;
      const ours = !e.defaultPrevented && !busy();
      // Without this the browser would refuse the drop, or open the file in place of the app.
      e.preventDefault();
      setOver(ours);
    };
    const leave = (e: DragEvent) => {
      if (e.relatedTarget === null) setOver(false);
    };
    const drop = (e: DragEvent) => {
      setOver(false);
      if (!isFile(e) || e.defaultPrevented) return;
      e.preventDefault();
      if (!busy()) void onFile(e.dataTransfer?.files[0]);
    };
    window.addEventListener("dragover", move);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", move);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [onFile]);
  return over;
}

/** One message after an import, with Undo. Ctrl+Z does the same while it shows. */
function useUndoToast(): (done: BankFileImported) => void {
  const client = useQueryClient();
  const [last, setLast] = useState<Undoable | null>(null);
  const undone = useRef(new Set<number>());

  const undo = async ({ undoId, toast: id }: Undoable) => {
    if (undone.current.has(undoId)) return;
    undone.current.add(undoId);
    setLast(null);
    toast.dismiss(id);
    try {
      await call("import:undo", { undoId });
      toast(w.undone);
    } catch (e) {
      showFailure(e, w.failed.undo);
    } finally {
      await refreshLedger(client);
    }
  };
  useShortcuts({ undoImport: last ? () => void undo(last) : undefined });

  return (done) => {
    const gone = () => setLast((l) => (l?.undoId === done.undoId ? null : l));
    const id: string | number = toast.success(w.done(done.added), {
      description: done.completed > 0 ? w.doneCompleted(done.completed) : undefined,
      duration: TOAST_MS,
      action: { label: w.undo, onClick: () => void undo({ undoId: done.undoId, toast: id }) },
      onDismiss: gone,
      onAutoClose: gone,
    });
    setLast({ undoId: done.undoId, toast: id });
  };
}

/** Screenshot aid: see import-shot.ts. */
function useDemoShot(accounts: Parameters<typeof startForm>[1] | undefined, show: (opened: OpenedBankFile) => void) {
  const shot = useShot();
  const ready = accounts !== undefined;
  useEffect(() => {
    if (!shot?.startsWith("import-") || !ready) return;
    const id = setTimeout(async () => {
      const file = { name: SHOT_FILE_NAME, bytes: new TextEncoder().encode(SHOT_FILE_TEXT) };
      const read = await call("import:read", file);
      if (read.kind !== "table") return;
      const bank = accounts.find((a) => a.kind === "bank");
      const preset = shot === "import-map" || !bank ? undefined : { ...startForm(read, accounts), account: bank.id };
      show({ key: 1, file, read, preset });
      if (shot === "import-done") {
        setTimeout(() => document.querySelector<HTMLButtonElement>('[data-slot="dialog-content"] button[type="submit"]')?.click(), 800);
      }
    }, 400);
    return () => clearTimeout(id);
    // Once per load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot, ready]);
}
