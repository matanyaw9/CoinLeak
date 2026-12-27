// Spec 66: puts a synced row on another day. The bank's own date is kept
// behind it, so the next sync still knows the row.

import { useState } from "react";
import type { IsoDate, TransactionRow } from "@shared/types";
import { s } from "@/strings";
import { formatDateNumeric } from "@/lib/format";
import { parseDate, toIsoDate } from "@/lib/month";
import { DateField } from "@/components/common/date-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/** The last day of this month: a later one would not be on any list yet. */
function lastDay(): IsoDate {
  const now = new Date();
  return toIsoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
}

export function DateDialog({ row, onClose, onMove }: { row: TransactionRow; onClose: () => void; onMove: (date: IsoDate | null) => void }) {
  const [date, setDate] = useState<string>(row.date);
  const original = row.originalDate ?? row.date;
  const max = lastDay();
  const tooLate = date > max;
  const ok = date !== "" && !tooLate && !Number.isNaN(parseDate(date).getTime());
  const move = (to: IsoDate | null) => {
    onClose();
    if (to !== row.date) onMove(to);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md p-7" closeLabel={s.moveDate.cancel}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (ok) move(date);
          }}
        >
          <DialogTitle>
            {s.moveDate.title} <bdi>{row.description.trim()}</bdi>
          </DialogTitle>
          <DialogDescription className="mt-2 leading-relaxed text-pretty">{s.moveDate.body(formatDateNumeric(original))}</DialogDescription>
          <div className="mt-5">
            <DateField value={date} onChange={setDate} max={max} label={s.moveDate.label} invalid={tooLate} />
            {tooLate && (
              <p role="alert" className="mt-1.5 text-xs text-destructive">
                {s.moveDate.tooLate}
              </p>
            )}
          </div>
          <div className="mt-6 flex items-center justify-end gap-2">
            {row.originalDate !== null && (
              <Button type="button" variant="outline" className="me-auto" onClick={() => move(null)}>
                {s.moveDate.back(formatDateNumeric(row.originalDate))}
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={onClose}>
              {s.moveDate.cancel}
            </Button>
            <Button type="submit" disabled={!ok}>
              {s.moveDate.save}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
