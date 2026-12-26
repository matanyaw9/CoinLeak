// Searchable category popover: the three-level tree while browsing (every
// level pickable, spec 34), a flat list of full paths while searching, and a
// last row that turns the popover into a short new-category form (spec 52).
// Arrow keys move, Enter picks (the first match while searching), Esc goes back, then closes.
// Adapted from Spent (github.com/Shaya16/Spent), src/components/transactions/category-picker.tsx.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, Search } from "lucide-react";
import type { Category, CategoryKind } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { pathOf, treeOf, type CategoryIndex } from "@/lib/categories";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { QuickAdd, newRowLabel } from "./category-quick-add";

const KIND_LABEL: Record<CategoryKind, () => string> = {
  expense: () => s.picker.spending,
  transfer: () => s.flow.pickerTransfer,
  income: () => s.picker.income,
};

export interface PickerItem {
  category: Category;
  /** The name while browsing, the full path while searching. */
  label: string;
  /** Indent level: 1 for a top-level category, and always 1 while searching. */
  depth: number;
}

/** Transfers (savings, investments) can go either way, so they sit in the middle. */
export function kindsFor(preferKind: CategoryKind): CategoryKind[] {
  if (preferKind === "transfer") return ["transfer", "expense", "income"];
  return preferKind === "income" ? ["income", "transfer", "expense"] : ["expense", "transfer", "income"];
}

/** What the picker lists, in order: the tree by kind, or the categories whose full path holds the search. */
export function pickerItems(index: CategoryIndex, preferKind: CategoryKind, query: string): PickerItem[] {
  const q = query.trim().toLowerCase();
  const tree = kindsFor(preferKind).flatMap((kind) => treeOf(index, kind));
  if (!q) return tree.map(({ category, depth }) => ({ category, label: category.name, depth }));
  return tree
    .map(({ category }) => ({ category, label: pathOf(index, category), depth: 1 }))
    .filter((item) => item.label.toLowerCase().includes(q));
}

const INDENT = ["", "ps-2", "ps-7", "ps-12"];

/** The search the next picker to open starts with: set only by a screenshot run. */
let demoSearch: string | null = null;
/** Whether that picker opens on the new-category form (spec 52), again only for a screenshot run. */
let demoForm = false;

/**
 * Screenshot aid (spec 34), called once by the Transactions page's screenshot
 * hooks (demo-shot.ts) for `?shot=pick-<text>`: opens the first picker on the
 * page, as a click would, with `text` typed in its search. `pick-new-<text>`
 * opens it on the new-category form (spec 52), "Inside" set to the first group.
 */
export function openFirstPicker(text: string): void {
  demoForm = text.startsWith("new-");
  demoSearch = demoForm ? text.slice("new-".length) : text;
  document.querySelector<HTMLElement>("[data-category-picker]")?.click();
}

interface PickerProps {
  index: CategoryIndex;
  /** The current category, marked with a check. */
  value?: number | null;
  preferKind?: CategoryKind;
  onSelect: (category: Category | null) => void;
}

/**
 * Every Transactions row has one of these, closed. A closed picker only keeps
 * whether it is open: the search and the list live in `PickerList`, which
 * exists only while the popover is open (its portal unmounts when closed).
 */
export function CategoryPicker({
  index,
  value,
  preferKind = "expense",
  onSelect,
  children,
  triggerClassName,
  align = "start",
  side,
  sideOffset,
  returnFocus,
  openOnTab = false,
}: PickerProps & {
  children: ReactNode;
  triggerClassName?: string;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom" | "right";
  sideOffset?: number;
  /** What takes focus when it closes; the button itself when left out or null. False: focus is placed elsewhere. */
  returnFocus?: () => HTMLElement | null | false;
  /** Reaching the button with the keyboard opens it, ready to type. */
  openOnTab?: boolean;
}) {
  // Null while closed; while open, the search it opened with, and whether a screenshot run opened it.
  const [opened, setOpened] = useState<{ search: string; demo: boolean; form: boolean } | null>(null);
  // Spec 52: whether the new-category form is showing instead of the list.
  const [adding, setAdding] = useState(false);
  // At once, not after the closing animation: the next key may follow quickly.
  const leave = () => {
    const to = returnFocus?.();
    if (to) to.focus();
  };
  return (
    <Popover
      open={opened !== null}
      onOpenChange={(next, details) => {
        // Esc in the form goes back to the list; a second Esc closes.
        if (!next && adding && details.reason === "escape-key") {
          details.cancel();
          setAdding(false);
          return;
        }
        setAdding(false);
        if (!next && details.reason === "escape-key") leave();
        setOpened(next ? { search: demoSearch ?? "", demo: demoSearch !== null, form: demoForm } : null);
        demoSearch = null;
        demoForm = false;
      }}
    >
      <PopoverTrigger
        data-category-picker=""
        className={triggerClassName}
        onFocus={(e) => {
          // Not for a click, which opens it anyway, nor on the way out of the open list.
          const from = e.relatedTarget;
          if (!openOnTab || opened || !e.currentTarget.matches(":focus-visible") || from?.closest("[data-slot=popover-content], [data-base-ui-focus-guard]")) return;
          setOpened({ search: "", demo: false, form: false });
        }}
      >
        {children}
      </PopoverTrigger>
      {/* Hidden screenshot runs never advance animations; a demo open skips them. */}
      <PopoverContent align={align} side={side} sideOffset={sideOffset} finalFocus={returnFocus && (() => returnFocus() ?? true)} className={cn("w-80 p-0", opened?.demo && "!animate-none")}>
        <PickerList
          index={index}
          value={value}
          preferKind={preferKind}
          start={opened?.search ?? ""}
          adding={adding}
          setAdding={setAdding}
          demoForm={opened?.form ?? false}
          onSelect={(c) => {
            setOpened(null);
            setAdding(false);
            onSelect(c);
            leave();
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** The open picker: the search box and the list. A new one each time the picker opens. */
function PickerList({
  index,
  value,
  preferKind = "expense",
  start,
  adding,
  setAdding,
  demoForm,
  onSelect,
}: PickerProps & { start: string; adding: boolean; setAdding: (adding: boolean) => void; demoForm: boolean }) {
  const idBase = useId();
  const [query, setQuery] = useState(start);
  const searching = query.trim() !== "";
  const items = pickerItems(index, preferKind, query);
  // Opening on the current category, or on the first match of a typed search.
  const [active, setActive] = useState(() => (searching ? 0 : items.findIndex((item) => item.category.id === value)));
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // "No category" is the last choice while browsing, when there is one to clear.
  const withNone = !searching && value != null;
  // "+ New category" is always the last row (spec 52), after "No category".
  const newIndex = items.length + (withNone ? 1 : 0);
  const count = newIndex + 1;

  // Focus after the popup is positioned, so the page does not jump; again when the form goes back to the list.
  useEffect(() => {
    if (adding) return;
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [adding]);

  // A screenshot run opens straight on the form.
  useEffect(() => {
    if (demoForm) setAdding(true);
  }, [demoForm, setAdding]);

  // Keep the highlighted line in view as the arrow keys move it.
  useEffect(() => {
    list.current?.querySelector("[data-active='true']")?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (i: number) => {
    if (i >= 0 && i < items.length) onSelect((items[i] as PickerItem).category);
    else if (withNone && i === items.length) onSelect(null);
    else if (i === newIndex) setAdding(true);
  };
  const optionId = (i: number) => `${idBase}-${i}`;

  const row = (item: PickerItem, i: number) => {
    const c = item.category;
    return (
      <button
        key={c.id}
        id={optionId(i)}
        type="button"
        role="option"
        aria-selected={active === i}
        data-active={active === i}
        tabIndex={-1}
        onClick={() => onSelect(c)}
        onMouseMove={() => active !== i && setActive(i)}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-lg py-1.5 pe-2 text-start text-sm transition-colors",
          INDENT[item.depth] ?? "ps-12",
          item.depth === 1 && !searching && (index.children.get(c.id)?.length ?? 0) > 0 && "font-medium",
          active === i && "bg-accent",
        )}
      >
        <span className="w-5 shrink-0 text-center leading-none">{c.emoji}</span>
        {searching ? (
          // The full path wraps rather than hiding the name; what is above it is muted.
          <span className="min-w-0 flex-1 break-words">
            <span className="text-muted-foreground">{item.label.slice(0, item.label.length - c.name.length)}</span>
            <span className="whitespace-nowrap">{c.name}</span>
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
        )}
        {value === c.id && <Check className="size-3.5 text-primary" />}
      </button>
    );
  };

  if (adding) {
    return (
      <QuickAdd
        index={index}
        name={query.trim()}
        preferKind={preferKind}
        inFirstGroup={demoForm}
        onCreated={onSelect}
        onBack={() => setAdding(false)}
      />
    );
  }

  return (
    <>
      <div className="flex items-center gap-2 border-b border-border px-3.5 py-3">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input
          ref={input}
          value={query}
          role="combobox"
          aria-expanded
          aria-controls={`${idBase}-list`}
          aria-activedescendant={active >= 0 ? optionId(active) : undefined}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(e.target.value.trim() ? 0 : -1);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              setActive((i) => Math.min(count - 1, Math.max(0, i + step)));
            } else if (e.key === "Enter" && active >= 0) {
              e.preventDefault();
              pick(active);
            }
          }}
          placeholder={s.picker.search}
          className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div ref={list} id={`${idBase}-list`} role="listbox" className="max-h-80 overflow-y-auto p-1.5">
        {searching && items.length === 0 && (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">{s.picker.noMatch}</p>
        )}
        {items.map((item, i) => {
          const kind = item.category.kind;
          const header = !searching && (i === 0 || (items[i - 1] as PickerItem).category.kind !== kind);
          return (
            <div key={item.category.id} className={cn(header && i > 0 && "pt-1")}>
              {header && (
                <div className="px-2 pt-2 pb-1 text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                  {KIND_LABEL[kind]()}
                </div>
              )}
              {row(item, i)}
            </div>
          );
        })}
        {withNone && (
          <button
            id={optionId(items.length)}
            type="button"
            role="option"
            aria-selected={active === items.length}
            data-active={active === items.length}
            tabIndex={-1}
            onClick={() => onSelect(null)}
            onMouseMove={() => active !== items.length && setActive(items.length)}
            className={cn(
              "mt-1 flex w-full items-center gap-2.5 rounded-lg border-t border-border px-2 py-2 text-start text-sm text-muted-foreground transition-colors",
              active === items.length && "bg-accent",
            )}
          >
            <span className="w-5" />
            {s.picker.none}
          </button>
        )}
        <button
          id={optionId(newIndex)}
          type="button"
          role="option"
          aria-selected={active === newIndex}
          data-active={active === newIndex}
          tabIndex={-1}
          onClick={() => setAdding(true)}
          onMouseMove={() => active !== newIndex && setActive(newIndex)}
          className={cn(
            "mt-1 flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-start text-sm text-primary transition-colors",
            !withNone && "border-t border-border",
            active === newIndex && "bg-accent",
          )}
        >
          <span className="min-w-0 flex-1 break-words">{newRowLabel(index, query)}</span>
        </button>
      </div>
    </>
  );
}
