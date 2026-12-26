// The category of the chosen Splitwise expense (spec 65), on its card. It starts as
// the one chosen for Splitwise's own category, and every answer uses it.

import { useMemo } from "react";
import { ChevronDown } from "lucide-react";
import type { SharedItem } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { useCategories } from "@/lib/hooks";
import { indexCategories, pathOf } from "@/lib/categories";
import { CategoryBubble } from "@/components/common/chips";
import { CategoryPicker } from "@/components/transactions/category-picker";
import { Button } from "@/components/ui/button";
import type { ItemSorting } from "./match-actions";

/** `onClosed`: what takes focus after a pick or Esc, so the next key can answer. */
export function ItemCategory({ item, sorting, onClosed }: { item: SharedItem; sorting: ItemSorting; onClosed: () => HTMLElement | null | false }) {
  const categories = useCategories().data;
  const index = useMemo(() => indexCategories(categories ?? []), [categories]);
  const { busy, setOne, setAll } = sorting;
  const category = item.categoryId === null ? undefined : index.byId.get(item.categoryId);
  const offerAll = category !== undefined && item.categorySource === "user" && item.categoryForAll !== category.id;
  return (
    <div data-item-category="" className="mt-2.5 border-t border-primary/20 pt-2.5">
      <div className="flex items-center gap-3 text-sm">
        <span className="shrink-0 text-muted-foreground">{s.match.category}</span>
        <CategoryPicker
          index={index}
          value={item.categoryId}
          onSelect={(c) => {
            // What is shared is spending, so income and savings do not fit.
            if (c === null || c.kind === "expense") setOne({ id: item.id, categoryId: c?.id ?? null });
          }}
          returnFocus={onClosed}
          openOnTab={!category}
          // Over the answers, which wait for it anyway; the list stays in sight.
          side="right"
          sideOffset={56}
          triggerClassName={cn(
            "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-input bg-card px-2.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50",
            !category && "border-dashed border-status-heads-up/60 bg-status-heads-up/8",
          )}
        >
          {category && <CategoryBubble category={category} size={20} />}
          <span className="min-w-0 flex-1 truncate text-start">{category ? pathOf(index, category) : s.rules.editor.chooseCategory}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </CategoryPicker>
      </div>
      {offerAll && (
        <p className="mt-2 flex items-center justify-between gap-3 text-xs text-pretty text-muted-foreground">
          {s.match.sorted.askAll(item.category, category.name)}
          <Button variant="outline" size="xs" disabled={busy} onClick={() => setAll({ name: item.category, category })}>
            {s.match.sorted.useAll}
          </Button>
        </p>
      )}
    </div>
  );
}
