// A button that opens a short list to choose from (spec 72): the column roles,
// the account and the provider. The list is one Tab stop; arrows move in it
// and Enter chooses (lib/roving.ts).

import { useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useRoving, type RovingItem } from "@/lib/roving";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface Option<T> {
  value: T;
  label: ReactNode;
}

export function ListPicker<T extends string | number>({
  value,
  options,
  onSelect,
  label,
  roving,
  autoFocus,
  className,
  children,
}: {
  autoFocus?: boolean;
  value: T | null;
  options: Option<T>[];
  onSelect: (value: T) => void;
  /** What is being chosen, for screen readers. */
  label: string;
  /** When the buttons of several pickers are one list: this button's place in it. */
  roving?: RovingItem;
  className?: string;
  /** What the button shows. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        {...roving}
        autoFocus={autoFocus}
        aria-label={label}
        className={cn(
          "flex h-9 min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-accent",
          className,
        )}
      >
        <span className="min-w-0 truncate text-start">{children}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto max-w-80 min-w-44 p-1.5">
        <Options
          label={label}
          value={value}
          options={options}
          onSelect={(v) => {
            setOpen(false);
            onSelect(v);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Drawn only while open, so the focus starts on the chosen line each time. */
function Options<T extends string | number>({
  value,
  options,
  onSelect,
  label,
}: {
  value: T | null;
  options: Option<T>[];
  onSelect: (value: T) => void;
  label: string;
}) {
  const chosen = options.findIndex((o) => o.value === value);
  const { list, item } = useRoving(
    options.map((o) => o.value),
    { start: Math.max(chosen, 0) },
  );
  return (
    <div role="listbox" aria-label={label} ref={list} className="max-h-72 overflow-y-auto">
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="option"
          aria-selected={i === chosen}
          {...item(i)}
          onClick={() => onSelect(o.value)}
          className="flex w-full items-center justify-between gap-4 rounded-lg px-2.5 py-1.5 text-start text-sm outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <span className="min-w-0 truncate">{o.label}</span>
          <Check className={cn("size-4 shrink-0 text-primary", i !== chosen && "invisible")} />
        </button>
      ))}
    </div>
  );
}
