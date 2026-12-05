// Floating bar while rows are selected: how many, categorize, make a rule,
// ignore or count again, paid with (spec 55, key P), move to trash, clear (Esc,
// spec 31). Spec 36: the tooltips name the keys, I and Delete.
// Adapted from Spent (github.com/Shaya16/Spent), src/components/transactions/bulk-action-bar.tsx.

import { Menu } from "@base-ui/react/menu";
import { Check, CircleOff, Eye, EyeOff, LoaderCircle, Tags, Trash2, WalletCards, WandSparkles, X } from "lucide-react";
import { PAID_WITH, type Category, type PaidWith } from "@shared/types";
import { s } from "@/strings";
import type { CategoryIndex } from "@/lib/categories";
import { useShot } from "@/lib/shot";
import { cn } from "@/lib/utils";
import { isMac, keyFor } from "@/lib/shortcuts";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/tooltip";
import { CategoryPicker } from "./category-picker";
import { PAID_WITH_ICON } from "./row-menu-entries";

const ACTION = "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-50";

export function BulkBar({
  count,
  pending,
  index,
  ignored,
  onCategory,
  onMakeRule,
  onIgnore,
  paidWith,
  onPaidWith,
  paidWithOpen,
  onPaidWithOpenChange,
  onTrash,
  onClear,
}: {
  count: number;
  pending: boolean;
  index: CategoryIndex;
  /** Every selected row is ignored already, so the action counts them again. */
  ignored: boolean;
  onCategory: (category: Category | null) => void;
  onMakeRule: () => void;
  onIgnore: () => void;
  /** Spec 55: the way to pay every selected row shares, if they share one. */
  paidWith?: PaidWith;
  /** null is Not set. */
  onPaidWith: (value: PaidWith | null) => void;
  paidWithOpen: boolean;
  onPaidWithOpenChange: (open: boolean) => void;
  onTrash: () => void;
  onClear: () => void;
}) {
  // Hidden screenshot runs never advance animations, so demo shots skip it.
  const still = useShot() !== null;
  const mac = isMac();
  return (
    <div className="pointer-events-none sticky bottom-6 z-30 mt-6 flex justify-center">
      <div
        className={cn(
          "pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-popover py-1.5 ps-4 pe-1.5 shadow-xl shadow-black/10 dark:shadow-black/40",
          !still && "animate-in fade-in-0 slide-in-from-bottom-2",
        )}
      >
        <span className="flex min-w-20 items-center text-sm font-medium tabular-nums">
          {pending ? <LoaderCircle className="size-4 animate-spin" /> : s.transactions.selected(count)}
        </span>
        <span className="mx-1 h-5 w-px bg-border" />
        <CategoryPicker index={index} side="top" align="center" onSelect={onCategory} triggerClassName={ACTION}>
          <Tags className="size-4" />
          {s.transactions.categorize}
        </CategoryPicker>
        <button type="button" className={ACTION} onClick={onMakeRule} disabled={pending}>
          <WandSparkles className="size-4" />
          {s.bulk.makeRule}
        </button>
        <Hint label={ignored ? s.rowMenu.countAgain : s.rowMenu.ignore} keys={keyFor("ignoreRows", mac)}>
          <button type="button" className={ACTION} onClick={onIgnore} disabled={pending}>
            {ignored ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
            {ignored ? s.rowMenu.countAgain : s.bulk.ignore}
          </button>
        </Hint>
        <PaidWithMenu
          current={paidWith}
          disabled={pending}
          open={paidWithOpen}
          onOpenChange={onPaidWithOpenChange}
          onSelect={onPaidWith}
          keys={keyFor("paidWith", mac)}
        />
        <Hint label={s.rowMenu.trash} keys={keyFor("deleteRows", mac)}>
          <button type="button" className={ACTION} onClick={onTrash} disabled={pending}>
            <Trash2 className="size-4" />
            {s.bulk.trash}
          </button>
        </Hint>
        <Hint label={s.transactions.clearSelection} keys={keyFor("clearSelection", mac)}>
          <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={s.transactions.clearSelection} onClick={onClear}>
            <X />
          </Button>
        </Hint>
      </div>
    </div>
  );
}

const MENU_POPUP =
  "z-50 min-w-48 origin-(--transform-origin) rounded-2xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg shadow-black/10 outline-none data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 transition-[opacity,scale] duration-150 dark:shadow-black/40";
const MENU_ITEM =
  "flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none select-none data-[highlighted]:bg-accent";

/** Spec 55: the "Paid with..." button and its list, opening above the bar. P opens it too. */
function PaidWithMenu({
  current,
  disabled,
  open,
  onOpenChange,
  onSelect,
  keys,
}: {
  current?: PaidWith;
  disabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (value: PaidWith | null) => void;
  keys: string;
}) {
  return (
    <Menu.Root open={open} onOpenChange={onOpenChange}>
      <Hint label={s.paidWith.bulkLabel} keys={keys}>
        <Menu.Trigger className={ACTION} disabled={disabled}>
          <WalletCards className="size-4" />
          {s.paidWith.bulk}
        </Menu.Trigger>
      </Hint>
      <Menu.Portal>
        <Menu.Positioner className="isolate z-50" side="top" align="center" sideOffset={10}>
          <Menu.Popup className={MENU_POPUP}>
            {PAID_WITH.map((id) => {
              const Icon = PAID_WITH_ICON[id];
              return (
                <Menu.Item key={id} className={MENU_ITEM} onClick={() => onSelect(id)}>
                  <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                  {s.paidWith.label[id]}
                  {current === id && <Check className="ms-auto size-4" />}
                </Menu.Item>
              );
            })}
            <div className="my-1 h-px bg-border" />
            <Menu.Item className={MENU_ITEM} onClick={() => onSelect(null)}>
              <CircleOff className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              {s.paidWith.notSet}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
