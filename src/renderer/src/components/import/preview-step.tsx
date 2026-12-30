// The second screen of a bank file import (spec 72): what pressing Import
// would add, what is left out and why, and the totals.

import { TriangleAlert } from "lucide-react";
import type { BankFilePreview } from "@shared/types";
import { s } from "@/strings";
import { formatDateNumeric, ils } from "@/lib/format";

const w = s.importFile;

export function PreviewStep({ preview, fileName, account }: { preview: BankFilePreview; fileName: string; account: React.ReactNode }) {
  const { added, completed, already, unreadable, unreadableRows, from, to } = preview;
  const lines = unreadableRows.join(", ") + (unreadable > unreadableRows.length ? ` ${w.andMore}` : "");
  const headline = added > 0 ? w.toAdd(added) : from === null ? w.nothingRead : completed > 0 ? w.completed(completed) : w.nothingNew;
  return (
    <div className="space-y-4">
      <div>
        <p className="font-heading text-2xl tracking-tight">{headline}</p>
        {already > 0 && added + completed > 0 && <p className="mt-1 text-sm text-muted-foreground">{w.already(already)}</p>}
        {completed > 0 && added > 0 && <p className="mt-1 text-sm text-muted-foreground">{w.completed(completed)}</p>}
      </div>

      <dl className="divide-y divide-border rounded-2xl border border-border text-sm">
        <Line label={w.into}>{account}</Line>
        <Line label={w.file}>
          <bdi>{fileName}</bdi>
        </Line>
        {from !== null && to !== null && <Line label={w.dates}>{w.dateRange(formatDateNumeric(from), formatDateNumeric(to))}</Line>}
        {added > 0 && (
          <>
            <Line label={w.moneyOut}>
              <span className="num">{ils(preview.out)}</span>
            </Line>
            <Line label={w.moneyIn}>
              <span className="num text-status-on-track">{ils(preview.in)}</span>
            </Line>
          </>
        )}
      </dl>

      {unreadable > 0 && (
        <p className="flex items-start gap-2 rounded-lg bg-status-heads-up/14 px-3 py-2 text-xs leading-relaxed">
          <TriangleAlert className="mt-px size-3.5 shrink-0 text-status-heads-up" />
          {w.unreadable(unreadable, lines)}
        </p>
      )}
    </div>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate text-end">{children}</dd>
    </div>
  );
}
