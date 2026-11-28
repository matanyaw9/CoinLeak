// Where a dragged category would land (F100): a gap that opens under the
// target, one level in, with a faint copy of the dragged line. It is always
// there at no height, so it can open and close smoothly.

import { GripVertical } from "lucide-react";
import type { Category } from "@shared/types";
import { cn } from "@/lib/utils";
import { CategoryBubble } from "@/components/common/chips";
import { TreeGuides } from "./tree-guides";

export function DropGap({ moved, depth }: { moved: Category | null; depth: number }) {
  return (
    // Every gap has the same height and timing: one closing above while another
    // opens below then leaves the line under the pointer under the pointer.
    <div aria-hidden className={cn("overflow-hidden transition-[height] duration-150 motion-reduce:transition-none", moved ? "h-13" : "h-0")}>
      {moved && (
        <div className="flex h-13 ps-2">
          <TreeGuides depth={depth} />
          <div className="my-1.5 me-5 flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-dashed border-primary/60 bg-card opacity-50">
            <GripVertical className="size-4 shrink-0 text-muted-foreground" />
            <CategoryBubble category={moved} size={28} />
            <span dir="auto" className="truncate text-[15px] font-medium">
              {moved.name}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
