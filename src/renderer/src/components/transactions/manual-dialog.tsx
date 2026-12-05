// Add or edit a cash transaction (spec 20): date, spending, income or
// neither, amount, description, optional category and note. Saved rows live
// in the cash wallet, which core makes on the first one.
// Spec 54: dates as dd-mm-yyyy, colored choices, and a Show it message after saving.

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown } from "lucide-react";
import type { IsoDate, TransactionRow } from "@shared/types";
import { s } from "@/strings";
import { showFailure } from "@/lib/failure";
import { cn } from "@/lib/utils";
import { toIsoDate } from "@/lib/month";
import { useShot } from "@/lib/shot";
import { pathOf, type CategoryIndex } from "@/lib/categories";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/misc";
import { Segmented, KIND_TONES } from "@/components/common/segmented";
import { DateField } from "@/components/common/date-field";
import { CategoryBubble } from "@/components/common/chips";
import { CategoryPicker } from "./category-picker";
import { useSaveManual } from "./cash-actions";
import {
  DESCRIPTION_MAX,
  NOTE_MAX,
  emptyForm,
  formOf,
  inputOf,
  neitherNeedsCategory,
  type Direction,
  type IsTransfer,
  type ManualForm,
} from "./manual-form";

const LABEL = "mb-1.5 block text-[13px] font-medium";
const TOAST_CLASS = "cash-toast cursor-pointer";

/** The message after saving: Show it on the button, or a click anywhere on the message (F114). */
export function announceCash(edited: boolean, show: () => void, stay = false) {
  toast.success(edited ? s.cash.updated : s.cash.added, {
    className: TOAST_CLASS,
    action: { label: s.cash.showIt, onClick: show },
    // A screenshot run keeps the message up.
    ...(stay ? { duration: Infinity } : {}),
  });
}

export function ManualDialog({
  open,
  onOpenChange,
  row,
  date,
  index,
  onShow,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The cash row to edit; null adds a new one. */
  row: TransactionRow | null;
  /** The day a new row starts on (the "+" of a day); today when null. */
  date?: IsoDate | null;
  index: CategoryIndex;
  /** Show it: jump to the saved row in the list. */
  onShow?: (id: number, date: IsoDate) => void;
}) {
  // A click on the message itself (not its buttons) does what Show it does.
  const latest = useRef<(() => void) | null>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest(`.${TOAST_CLASS.split(" ")[0]}`) && !target.closest("button")) latest.current?.();
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  const saved = (id: number, day: IsoDate, edited: boolean) => {
    const show = () => onShow?.(id, day);
    latest.current = show;
    if (onShow) announceCash(edited, show);
    else toast.success(edited ? s.cash.updated : s.cash.added);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-7" closeLabel={s.cash.cancel}>
        {/* A fresh form each time it opens, for the row (or day) it opens on. */}
        {open && <Form key={`${row?.id ?? "new"}-${date ?? ""}`} row={row} date={date ?? null} index={index} onSaved={saved} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function Form({
  row,
  date,
  index,
  onSaved,
  onDone,
}: {
  row: TransactionRow | null;
  date: IsoDate | null;
  index: CategoryIndex;
  onSaved: (id: number, date: IsoDate, edited: boolean) => void;
  onDone: () => void;
}) {
  const isTransfer: IsTransfer = (id) => index.byId.get(id)?.kind === "transfer";
  const shot = useShot();
  const [form, setForm] = useState<ManualForm>(() => {
    if (row) return formOf(row, isTransfer);
    const start = emptyForm(date ?? toIsoDate(new Date()));
    // Screenshot aid: ?shot=cash-neither opens on Neither with a pocket category.
    if (shot !== "cash-neither") return start;
    const pocket = [...index.byId.values()].find((c) => c.kind === "transfer");
    return { ...start, direction: "neither", amount: "50", description: "Cash into savings", categoryId: pocket?.id ?? null };
  });
  const set = (patch: Partial<ManualForm>) => setForm((f) => ({ ...f, ...patch }));
  const save = useSaveManual();
  const input = inputOf(form, isTransfer);
  const category = form.categoryId != null ? index.byId.get(form.categoryId) : undefined;
  const needsPocket = neitherNeedsCategory(form, isTransfer);

  const pick = (direction: Direction) => {
    // Neither takes only "Between my pockets" categories, so another one is let go.
    const keep = direction !== "neither" || (form.categoryId != null && isTransfer(form.categoryId));
    set({ direction, categoryId: keep ? form.categoryId : null });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input) return;
    save.mutate(
      { id: row?.id ?? null, input },
      {
        onSuccess: (id) => {
          onSaved(id, input.date, row !== null);
          onDone();
        },
        onError: (err) => showFailure(err, row ? s.errors.failed.editCash : s.errors.failed.addCash),
      },
    );
  };

  return (
    <form onSubmit={submit}>
      <DialogTitle>{row ? s.cash.editTitle : s.cash.addTitle}</DialogTitle>
      <DialogDescription className="mt-1.5">{s.cash.body}</DialogDescription>

      <div className="mt-6 space-y-4">
        <div>
          <Segmented<Direction>
            label={s.cash.kindLabel}
            value={form.direction}
            onChange={pick}
            options={[
              { value: "out", label: s.cash.out, tone: KIND_TONES.expense },
              { value: "in", label: s.cash.in, tone: KIND_TONES.income },
              { value: "neither", label: s.cash.neither, tone: KIND_TONES.transfer, title: s.cash.neitherHint },
            ]}
          />
          {form.direction === "neither" && <p className="mt-2 text-xs text-muted-foreground">{s.cash.neitherHint}</p>}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className={LABEL}>{s.cash.amount}</span>
            <Input
              autoFocus
              dir="ltr"
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => set({ amount: e.target.value })}
              placeholder="0.00"
              className="h-10 num"
            />
          </label>
          <div>
            <span className={LABEL}>{s.cash.date}</span>
            <DateField value={form.date} onChange={(d) => set({ date: d })} label={s.cash.date} />
          </div>
        </div>

        <label className="block">
          <span className={LABEL}>{s.cash.description}</span>
          <Input
            dir="auto"
            value={form.description}
            maxLength={DESCRIPTION_MAX}
            onChange={(e) => set({ description: e.target.value })}
            placeholder={s.cash.descriptionPlaceholder}
            className="h-10"
          />
        </label>

        <div>
          <span className={LABEL}>{s.cash.category}</span>
          <CategoryPicker
            index={index}
            value={form.categoryId}
            preferKind={form.direction === "in" ? "income" : form.direction === "neither" ? "transfer" : "expense"}
            onSelect={(c) => set({ categoryId: c?.id ?? null })}
            triggerClassName="flex h-10 w-full items-center gap-2 rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            {category && <CategoryBubble category={category} size={22} />}
            <span className={cn("min-w-0 flex-1 truncate text-start", !category && "text-muted-foreground")}>
              {category ? pathOf(index, category) : form.direction === "neither" ? s.cash.categoryRequired : s.cash.categoryOptional}
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          </CategoryPicker>
          {needsPocket && <p className="mt-1.5 text-xs text-muted-foreground">{s.cash.neitherNeedsCategory}</p>}
        </div>

        <label className="block">
          <span className={LABEL}>{s.cash.note}</span>
          <textarea
            dir="auto"
            rows={2}
            value={form.note}
            maxLength={NOTE_MAX}
            onChange={(e) => set({ note: e.target.value })}
            className="w-full resize-none rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
          />
        </label>
      </div>

      <div className="mt-7 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          {s.cash.cancel}
        </Button>
        <Button type="submit" disabled={!input || save.isPending}>
          {s.cash.save}
        </Button>
      </div>
    </form>
  );
}
