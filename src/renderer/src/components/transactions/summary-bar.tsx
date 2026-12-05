// Income, Spent and Left for the chosen period at the top of Transactions
// (spec 17, F22), plus what moved to savings when anything did. The same
// numbers and words as the Home hero, from core.

import type { Agorot } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { Money } from "@/components/common/money";
import { leftReason } from "@/components/common/left-words";
import { Skeleton } from "@/components/ui/misc";

type Numbers = { income: Agorot; spending: Agorot; left: Agorot; transfers: Agorot };

export function SummaryBar({ summary, current }: { summary: Numbers | undefined; current: boolean }) {
  if (!summary) return <Skeleton className="mb-4 h-[76px] w-full rounded-3xl" />;
  const { left, transfers: moved } = summary;
  const reason = leftReason(summary);
  return (
    <div
      className={cn(
        "mb-4 grid divide-x divide-border rounded-3xl border border-border bg-card py-4 rtl:divide-x-reverse",
        moved !== 0 ? "grid-cols-4" : "grid-cols-3",
      )}
    >
      <Stat label={s.home.income}>
        <Money amount={summary.income} className="text-status-on-track" />
      </Stat>
      <Stat label={s.home.spent}>
        <Money amount={summary.spending} />
      </Stat>
      <Stat
        label={current ? s.home.leftSoFar : s.home.left}
        hint={reason === "overspent" ? s.home.overspent : reason === "savings" ? s.home.belowFromSavings : undefined}
        warn={reason === "overspent"}
      >
        <Money amount={left} className={reason === "overspent" ? "text-status-over" : "text-foreground"} />
      </Stat>
      {moved !== 0 && (
        <Stat label={moved > 0 ? s.flow.movedToSavings : s.flow.takenFromSavings}>
          <Money amount={Math.abs(moved)} className="text-foreground" />
        </Stat>
      )}
    </div>
  );
}

function Stat({ label, hint, warn, children }: { label: string; hint?: string; warn?: boolean; children: React.ReactNode }) {
  return (
    <div className="min-w-0 px-6">
      <div className="flex items-baseline gap-2">
        <span className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
        {hint && <span className={cn("truncate text-xs", warn ? "text-status-over" : "text-muted-foreground")}>{hint}</span>}
      </div>
      <div className="mt-1.5 text-[22px] leading-none tracking-tight">{children}</div>
    </div>
  );
}
