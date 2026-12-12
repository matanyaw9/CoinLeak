// The recent files (spec 56), on the start screen and in Open recent. One
// Tab stop: arrows move, Enter opens, Delete removes it from the list. A
// file that is not there is greyed out.

import { FileText, X } from "lucide-react";
import type { RecentFile } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { useRoving } from "@/lib/roving";
import { isMac } from "@/lib/shortcuts";

const r = s.file.recent;

export function RecentList({
  files,
  onOpen,
  onRemove,
}: {
  files: RecentFile[];
  onOpen: (index: number) => void;
  onRemove: (index: number) => void;
}) {
  const { list, item } = useRoving(files.map((f) => `${f.folder}/${f.name}`));
  return (
    <>
      <ul ref={list} className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
        {files.map((file, i) => {
          const roving = item(i);
          return (
            <li key={`${file.folder}/${file.name}`} className="flex items-center gap-1 pe-2">
              <button
                type="button"
                {...roving}
                aria-disabled={file.missing}
                onClick={() => !file.missing && onOpen(i)}
                onKeyDown={(e) => {
                  if (e.key === "Delete" || (isMac() && e.key === "Backspace")) {
                    e.preventDefault();
                    onRemove(i);
                  } else roving.onKeyDown(e);
                }}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 text-start outline-none transition-colors focus-visible:bg-accent",
                  file.missing ? "cursor-default opacity-55" : "hover:bg-accent",
                )}
              >
                <FileText className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block truncate text-sm font-medium">
                    {file.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{file.folder}</span>
                </span>
                {file.missing && <span className="shrink-0 text-xs text-muted-foreground">{r.notFound}</span>}
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label={r.remove(file.name)}
                title={r.remove(file.name)}
                onClick={() => onRemove(i)}
                className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">{r.hint}</p>
    </>
  );
}
