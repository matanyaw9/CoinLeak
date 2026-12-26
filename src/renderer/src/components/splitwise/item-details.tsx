// On top of the Splitwise transactions (spec 65): all the file says about the chosen
// one, to help remember what it was, and Less spending when nothing was paid.

import { useMemo, useState } from "react";
import type { Category, SharedItem } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { formatDateNumeric, formatForeign } from "@/lib/format";
import { useCategories } from "@/lib/hooks";
import { indexCategories, pathOf } from "@/lib/categories";
import { CategoryBubble } from "@/components/common/chips";
import { CategoryPicker } from "@/components/transactions/category-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { itemAmount, notForMe, whoWasIn, type Part } from "./match-view";

/** `all`: every one of this name, new ones too. */
type LessAnswer = (category: Pick<Category, "id" | "name">, all: boolean) => void;

/** Everything the file says, to help remember what it was. */
export function ItemDetails({
  item,
  busy,
  onLess,
  onEndRule,
}: {
  item: SharedItem;
  busy: boolean;
  onLess: LessAnswer;
  onEndRule: () => void;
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
      {item.alike > 0 && <LessSpending item={item} busy={busy} onLess={onLess} />}
    </div>
  );
}

/** For an expense no payment is behind, such as roommates evening out the rent. */
function LessSpending({ item, busy, onLess }: { item: SharedItem; busy: boolean; onLess: LessAnswer }) {
  const categories = useCategories().data;
  const index = useMemo(() => indexCategories(categories ?? []), [categories]);
  const [asking, setAsking] = useState(false);
  const [picked, setPicked] = useState(item.categoryId);
  const category = picked === null ? undefined : index.byId.get(picked);
  const answer = (chosen: Category, all: boolean) => {
    setAsking(false);
    onLess(chosen, all);
  };
  return (
    <div className="mt-2 border-t border-primary/20 pt-2 text-sm">
      <p className="text-xs text-pretty text-muted-foreground">
        <span className="font-medium text-foreground">{notForMe(item) ? s.match.notForYou : s.match.lessTitle}</span>{" "}
        {(notForMe(item) ? s.match.notForYouBody : s.match.lessBody)(formatForeign(item.owed ?? 0, item.currency))}
      </p>
      <div className="mt-1.5 flex items-center gap-2">
        <CategoryPicker
          index={index}
          value={picked}
          onSelect={(c) => setPicked(c?.kind === "expense" ? c.id : null)}
          triggerClassName="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg bg-card px-2.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          {category && <CategoryBubble category={category} size={20} />}
          <span className={cn("min-w-0 flex-1 truncate text-start", !category && "text-muted-foreground")}>
            {category ? pathOf(index, category) : s.rules.editor.chooseCategory}
          </span>
        </CategoryPicker>
        <Button size="sm" variant="outline" disabled={busy || !category} onClick={() => setAsking(true)}>
          {s.match.less}
        </Button>
      </div>
      {category && (
        <Dialog open={asking} onOpenChange={setAsking}>
          <DialogContent className="max-w-md p-7">
            <DialogTitle>{s.match.askAll(item.description)}</DialogTitle>
            <DialogDescription className="mt-2 leading-relaxed text-pretty">{s.match.askAllBody(category.name, item.alike)}</DialogDescription>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => setAsking(false)}>
                {s.shared.cancel}
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => answer(category, true)}>
                {s.match.answerAll(item.alike)}
              </Button>
              <Button disabled={busy} onClick={() => answer(category, false)}>
                {s.match.answerOne}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
