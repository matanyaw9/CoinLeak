// The sidebar's bottom card (spec 56): the open file's name and whether it is
// saved, opening the File menu. In the demo it says the numbers are made up.

import { Fragment, useState } from "react";
import { Menu } from "@base-ui/react/menu";
import {
  ChevronsUpDown,
  Clock,
  FileDown,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Folder,
  FolderOpen,
  HardDriveDownload,
  type LucideIcon,
} from "lucide-react";
import type { OpenFile } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { isMac } from "@/lib/shortcuts";
import { hashParam } from "@/lib/shot";
import { KeyHint } from "@/components/common/key-hint";
import { exportCsv, openFile, saveCopy, showInFolder, useFileWindows } from "./file-actions";
import { fileMenuEntries, type FileAction } from "./file-menu-entries";
import { useFileState } from "./use-file";

const ICONS: Record<FileAction, LucideIcon> = {
  startNew: FilePlus2,
  open: FolderOpen,
  recent: Clock,
  oldData: HardDriveDownload,
  saveCopy: FileDown,
  exportCsv: FileSpreadsheet,
  showInFolder: Folder,
};

export function FileMenu() {
  const state = useFileState().data;
  const file = state?.open;
  const { startNew, showRecent, showStart } = useFileWindows();
  // Screenshot aid: `?shot=file-menu` and `?shot=old-menu` show the menu open.
  const [open, setOpen] = useState(["file-menu", "old-menu"].includes(hashParam("shot") ?? ""));
  if (!file) return <div className="h-[66px]" />;

  const run: Record<FileAction, () => void> = {
    startNew,
    open: openFile,
    recent: showRecent,
    oldData: showStart,
    saveCopy: () => void saveCopy(),
    exportCsv: () => void exportCsv(),
    showInFolder,
  };
  const name = file.demo ? s.file.demoName : file.name;

  return (
    <Menu.Root open={open} onOpenChange={setOpen}>
      <Menu.Trigger
        aria-label={s.file.menuLabel(name)}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-2xl px-3.5 py-3 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring/50",
          file.demo
            ? "border border-status-heads-up/30 bg-status-heads-up/10 hover:bg-status-heads-up/15"
            : "bg-sidebar-accent/60 hover:bg-sidebar-accent",
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-medium">
            {file.demo ? (
              <FlaskConical className="size-4 shrink-0 text-status-heads-up" strokeWidth={1.75} />
            ) : (
              <FileText className="size-4 shrink-0 text-primary" strokeWidth={1.75} />
            )}
            <span dir="auto" className="min-w-0 leading-snug break-words">
              {name}
            </span>
          </div>
          <p className={cn("mt-1 text-xs leading-snug text-muted-foreground", isTrouble(file) && "text-destructive")}>
            {statusWords(file)}
          </p>
        </div>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="isolate z-50" side="top" align="start" sideOffset={6}>
          <Menu.Popup className="z-50 min-w-72 origin-(--transform-origin) rounded-2xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg shadow-black/10 outline-none transition-[opacity,scale] duration-150 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 dark:shadow-black/40">
            {fileMenuEntries(file.demo, isMac(), (state?.oldProfiles.length ?? 0) > 0).map((entry) => {
              const Icon = ICONS[entry.action];
              return (
                <Fragment key={entry.action}>
                  {entry.separated && <Menu.Separator className="my-1 h-px bg-border" />}
                  <Menu.Item
                    disabled={entry.disabled}
                    onClick={run[entry.action]}
                    className="flex h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none select-none data-[disabled]:cursor-default data-[disabled]:opacity-50 data-[highlighted]:bg-accent"
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    <span className="flex-1">{entry.label}</span>
                    {entry.keys && <KeyHint keys={entry.keys} />}
                  </Menu.Item>
                </Fragment>
              );
            })}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

const isTrouble = (file: OpenFile) => !file.demo && (file.conflict || file.save === "failed");

function statusWords(file: OpenFile): string {
  if (file.demo) return s.file.demoHint;
  if (file.conflict) return s.file.changed;
  return { saved: s.file.saved, unsaved: s.file.saving, failed: s.file.notSaved }[file.save];
}
