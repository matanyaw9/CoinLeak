// Shown above every screen while the file waits for a choice (spec 56): it
// was changed on another computer while this one had unsaved changes.

import { TriangleAlert } from "lucide-react";
import { s } from "@/strings";
import { Button } from "@/components/ui/button";
import { resolveConflict } from "./file-actions";
import { useFileState } from "./use-file";

const c = s.file.conflict;

export function ConflictBanner() {
  if (!useFileState().data?.open?.conflict) return null;
  return (
    <div role="alert" className="border-b border-status-heads-up/40 bg-status-heads-up/15 px-8 py-4">
      <div className="mx-auto flex max-w-[1280px] items-start gap-3">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-status-heads-up" strokeWidth={1.75} />
        <div className="min-w-0">
          <p className="text-sm font-medium">{c.title}</p>
          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{c.body}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => resolveConflict("theirs")}>
              {c.theirs}
            </Button>
            <Button size="sm" variant="outline" onClick={() => resolveConflict("mine")}>
              {c.mine}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
