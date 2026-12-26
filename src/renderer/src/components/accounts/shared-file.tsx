// Adding a Splitwise export (spec 65): choosing or dropping the file, then the
// import dialog. The Splitwise page and Finance accounts both offer it. The
// file is read here; its path never leaves the window.

import { useCallback, useRef, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { indexCategories } from "@/lib/categories";
import { useCategories } from "@/lib/hooks";
import { showFailure } from "@/lib/failure";
import { useSharedGroups } from "./shared-actions";
import { FILE_MAX_BYTES } from "./shared-form";
import { SharedImportDialog, type OpenedFile } from "./shared-import";

export interface SharedFilePicker {
  /** Opens the system's file window. */
  choose: () => void;
  openText: (name: string, text: string) => Promise<void>;
  /** A file is held over the drop area. */
  over: boolean;
  /** For the element that takes a dropped file. */
  dropArea: Pick<React.ComponentProps<"div">, "onDragOver" | "onDragLeave" | "onDrop">;
  /** The hidden file box and the dialog; render it once. */
  parts: ReactNode;
}

export function useSharedFile(): SharedFilePicker {
  const groups = useSharedGroups().data;
  const categories = useCategories().data;
  const chooser = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<OpenedFile | null>(null);
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);

  const openText = useCallback(async (name: string, text: string) => {
    try {
      const info = await call("shared:read", { text });
      setFile((last) => ({ key: (last?.key ?? 0) + 1, name, text, info }));
      setOpen(true);
    } catch (e) {
      showFailure(e, s.shared.failed.read);
    }
  }, []);
  const openFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > FILE_MAX_BYTES) {
      toast.error(s.shared.failed.tooBig);
      return;
    }
    try {
      await openText(chosen.name, await chosen.text());
    } catch (e) {
      showFailure(e, s.shared.failed.read);
    }
  };

  return {
    choose: () => chooser.current?.click(),
    openText,
    over,
    dropArea: {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setOver(false);
        void openFile(e.dataTransfer.files[0]);
      },
    },
    parts: (
      <>
        <input
          ref={chooser}
          type="file"
          accept=".csv,text/csv"
          tabIndex={-1}
          aria-hidden
          className="hidden"
          onChange={(e) => {
            void openFile(e.target.files?.[0]);
            // Choosing the same file again must ask again.
            e.target.value = "";
          }}
        />
        {groups && categories && (
          <SharedImportDialog file={file} groups={groups} index={indexCategories(categories)} open={open} onOpenChange={setOpen} />
        )}
      </>
    ),
  };
}
