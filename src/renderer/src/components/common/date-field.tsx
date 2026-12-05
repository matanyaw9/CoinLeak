// A date the user types as dd-mm-yyyy (F111), instead of a type="date" box
// that follows the computer's language. The value in and out is yyyy-mm-dd.

import { useId, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import type { IsoDate } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { formatDateNumeric } from "@/lib/format";
import { parseDate, toIsoDate } from "@/lib/month";
import { Input } from "@/components/ui/misc";

/** "5-12-2026", "05/12/2026" or "5.12.2026" as `2026-12-05`; null when it is not a real day. */
export function parseTypedDate(text: string): IsoDate | null {
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text.trim());
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const real = new Date(year, month - 1, day);
  if (real.getFullYear() !== year || real.getMonth() !== month - 1 || real.getDate() !== day) return null;
  return toIsoDate(real);
}

/** The box's text for a value: "05-12-2026", or nothing for a value that is not a day. */
export function dateText(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDateNumeric(value) : "";
}

/** One day earlier or later (across month ends); null when `value` is not a day. */
export function stepDate(value: string, delta: -1 | 1): IsoDate | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = parseDate(value);
  d.setDate(d.getDate() + delta);
  return toIsoDate(d);
}

export function DateField({
  value,
  onChange,
  min,
  max,
  label,
  className,
  inputClassName,
  invalid,
}: {
  value: string;
  /** Called with a yyyy-mm-dd day, or "" while the box holds something that is not a day. */
  onChange: (value: string) => void;
  min?: IsoDate;
  max?: IsoDate;
  /** The box's name for screen readers, when no visible label wraps it. */
  label?: string;
  className?: string;
  /** Sizes the text box itself. */
  inputClassName?: string;
  /** The caller has its own reason to mark the box wrong. */
  invalid?: boolean;
}) {
  // What is in the box while the user types; null shows the value as a clean date.
  const [draft, setDraft] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const messageId = useId();
  const shown = draft ?? dateText(value);
  const bad = draft !== null && draft.trim() !== "" && parseTypedDate(draft) === null;

  const type = (text: string) => {
    setDraft(text);
    onChange(parseTypedDate(text) ?? "");
  };
  const move = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const next = stepDate(value, e.key === "ArrowUp" ? 1 : -1);
    if (!next || (min && next < min) || (max && next > max)) return;
    e.preventDefault();
    setDraft(null);
    onChange(next);
  };
  const openPicker = () => {
    const el = picker.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
    }
  };

  return (
    <div className={className}>
      <div className="relative">
        <Input
          dir="ltr"
          inputMode="numeric"
          autoComplete="off"
          aria-label={label}
          aria-invalid={bad || invalid}
          aria-describedby={bad ? messageId : undefined}
          placeholder={s.date.placeholder}
          value={shown}
          maxLength={10}
          onChange={(e) => type(e.target.value)}
          onKeyDown={move}
          onBlur={() => !bad && setDraft(null)}
          className={cn("h-10 num pe-10", inputClassName)}
        />
        <button
          type="button"
          aria-label={s.date.pick}
          onClick={openPicker}
          className="absolute inset-y-0 end-0 flex w-9 items-center justify-center rounded-e-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <CalendarDays className="size-4" />
        </button>
        {/* The system picker, off screen: it fills the box when a day is picked. */}
        <input
          ref={picker}
          type="date"
          tabIndex={-1}
          aria-hidden
          min={min}
          max={max}
          value={/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ""}
          onChange={(e) => {
            setDraft(null);
            onChange(e.target.value);
          }}
          className="pointer-events-none absolute end-0 bottom-0 h-0 w-0 opacity-0 dark:scheme-dark"
        />
      </div>
      {bad && (
        <p id={messageId} role="alert" className="mt-1 text-xs text-destructive">
          {s.date.notADay}
        </p>
      )}
    </div>
  );
}
