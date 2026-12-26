// On top of the Splitwise transactions (spec 65): all the file says about the chosen
// one, to help remember what it was, and what it counts as once answered.

import type { SharedItem } from "@shared/types";
import { s } from "@/strings";
import { formatDateNumeric, formatForeign } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { ItemCategory } from "./item-category";
import type { ItemSorting } from "./match-actions";
import { itemAmount, whoWasIn, type Part } from "./match-view";

/** Everything the file says, to help remember what it was. */
export function ItemDetails({
  item,
  busy,
  onEndRule,
  sorting,
  onClosed,
}: {
  item: SharedItem;
  busy: boolean;
  onEndRule: () => void;
  sorting: ItemSorting;
  onClosed: () => HTMLElement | null | false;
}) {
  const day = formatDateNumeric(item.date);
  const { payers, receivers, complete } = whoWasIn(item);
  const list = (parts: Part[]) =>
    parts.map((p, i) => (
      <span key={i}>
        {i > 0 && ", "}
        <bdi>{p.name}</bdi>
        {p.amount !== null && <span className="num text-muted-foreground"> {formatForeign(p.amount, item.currency)}</span>}
      </span>
    ));
  return (
    <div className="shrink-0 rounded-2xl border border-primary/30 bg-primary/[0.07] px-4 py-3">
      <div className="flex items-baseline gap-3">
        <p className="min-w-0 flex-1 truncate text-lg leading-snug font-semibold">
          <bdi>{item.description}</bdi>
        </p>
        <span className="num shrink-0 text-xl" dir="ltr">
          {itemAmount(item)}
        </span>
      </div>
      <p className="mt-0.5 text-sm text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">{day}</span> · {item.kind === "expense" && <>{item.category} · </>}
        <bdi>{item.group}</bdi>
      </p>
      {item.people.length === 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">{s.match.noPeople}</p>
      ) : item.kind === "payment" ? (
        <p className="mt-1 text-sm">
          {((item.money ?? 0) > 0 ? s.match.settleFrom : s.match.settleTo)(item.people.map((p) => p.name).join(", "))}
        </p>
      ) : (
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          <dt className="text-muted-foreground">{s.match.paidBy}</dt>
          <dd>{list(payers)}</dd>
          <dt className="text-muted-foreground">{s.match.paidFor}</dt>
          <dd>
            {list(receivers)}
            {!complete && <span className="text-muted-foreground"> {s.match.andPayers}</span>}
          </dd>
        </dl>
      )}
      {item.moneyBack && <p className="mt-1 text-sm text-muted-foreground">{s.match.lessDone(formatForeign(item.owed ?? 0, item.currency), day)}</p>}
      {item.moneyBack && item.backRule && (
        <p className="mt-1 flex items-center justify-between gap-3 text-xs text-muted-foreground">
          {s.match.ruleOn}
          <Button variant="outline" size="xs" disabled={busy} onClick={onEndRule}>
            {s.match.ruleEnd}
          </Button>
        </p>
      )}
      {/* A matched one has its payment's category, and a settle-up counts as nothing. */}
      {item.kind === "expense" && item.state !== "matched" && <ItemCategory item={item} sorting={sorting} onClosed={onClosed} />}
    </div>
  );
}
