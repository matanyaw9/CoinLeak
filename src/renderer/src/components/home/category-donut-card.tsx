// Spending by top-level category as a donut with a clickable list, drawn
// from core's lists (spec 44). The ring holds the groups with spending, small
// ones folded into "Other"; the list shows every group, one whose refunds
// beat its spending as money back, so it adds up to the total in the middle.
// Pointing at a slice or a name shows it there (spec 16); the tooltip beside
// the ring holds "Jump to transactions". A click opens a group one level
// down, with Back; any other goes back to all (spec 48 A). Keys: the names
// are one Tab stop, Enter or Space clicks, Backspace goes back, J jumps.

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { ArrowLeft, Ellipsis, Tag } from "lucide-react";
import type { Agorot, PeriodSummary } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { categorySlice, groupKey, groupSlice, otherSlice, ownRowsSlice, pathOf, type CategoryIndex, type Slice } from "@/lib/categories";
import { percent } from "@/lib/format";
import { usePeriod } from "@/lib/month-context";
import { useRoving } from "@/lib/roving";
import { useShot } from "@/lib/shot";
import { Card, CardHeader } from "@/components/common/card";
import { EmptyState } from "@/components/common/empty-state";
import { Money } from "@/components/common/money";
import { Button } from "@/components/ui/button";
import { chartAnimation } from "@/components/charts/chart-tooltip";
import { pathAfterClick, pathBack } from "./chart-click";
import { ChartMenu, JumpTooltip, TipPopup, useTip } from "./hover-tip";
import { useGroupFlow } from "./period-data";
import type { PeriodWords } from "./period-words";

/** An amount below zero, said as money back: "₪300 back" (spec 44). */
export function MoneyBack({ amount, className }: { amount: Agorot; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap text-status-on-track", className)}>
      <Money amount={-amount} decimals={false} /> {s.moneyBack.word}
    </span>
  );
}

export function CategoryDonutCard({
  summary,
  words,
  index,
  onJump,
}: {
  summary: PeriodSummary;
  words: PeriodWords;
  index: CategoryIndex;
  /** Transactions for this slice in the period. */
  onJump: (slice: Slice) => void;
}) {
  const { range } = usePeriod();
  const shot = useShot();
  // The groups opened, top level first: Back goes up one.
  const [path, setPath] = useState<number[]>(() => demoPath(shot, summary, index));
  const group = path.at(-1) ?? null;
  const opened = useGroupFlow(range, group);
  // A new period closes the group: its numbers belong to the old one.
  const rangeKey = `${range.from}:${range.to}`;
  const [seen, setSeen] = useState(rangeKey);
  if (seen !== rangeKey) {
    setSeen(rangeKey);
    setPath([]);
  }
  const groupCat = group != null ? index.byId.get(group) : undefined;

  const { donut } = summary;
  let all: Slice[];
  let slices: Slice[];
  let otherKeys: string[] = [];
  let total: Agorot;
  if (groupCat) {
    // Inside a group: its children, with its own rows as "Other in <name>"; refunds as money back.
    const nodes = (opened.data?.nodes ?? []).filter((n) => (n.kind === "spending" || n.kind === "refund") && n.categoryId != null);
    all = nodes.map((n) => {
      const id = n.categoryId as number;
      const slice = id === groupCat.id ? ownRowsSlice(index, id) : categorySlice(index, id);
      return { ...slice, amount: n.kind === "refund" ? -n.amount : n.amount };
    });
    slices = all.filter((x) => x.amount > 0);
    total = opened.data?.total ?? 0;
  } else {
    all = donut.groups.map((g) => groupSlice(index, g));
    slices = donut.ring.map((g) => groupSlice(index, g));
    if (donut.other) slices.push(otherSlice(donut.other.amount));
    otherKeys = donut.other?.categoryIds.map(groupKey) ?? [];
    total = summary.spending;
  }
  const ringTotal = groupCat ? slices.reduce((sum, x) => sum + x.amount, 0) : donut.ringTotal;

  // Demo screenshots: `?shot=donut-hover` points at the second slice.
  const [hover, setHover] = useState<string | null>(shot === "donut-hover" ? (slices[1]?.key ?? null) : null);
  const { box, tip, show, showAt, leave, keep, close, scrollTo } = useTip<string>();
  const { list: rowList, item: rowItem } = useRoving(all.map((x) => x.key));

  // A hovered list row lights its chart slice, which may be "Other".
  const litSlice = hover && otherKeys.includes(hover) ? "other" : hover;
  const litRows = new Set(hover === "other" ? otherKeys : hover ? [hover] : []);
  const sliceOf = (key: string | null) => (key ? (slices.find((x) => x.key === key) ?? all.find((x) => x.key === key)) : undefined);
  const focus = sliceOf(hover);
  // Shares are of what the ring draws; money back has none.
  const share = (amount: Agorot) => (amount < 0 ? "" : percent(amount, ringTotal));

  // Demo screenshots: `?shot=donut...` scroll here.
  useEffect(() => {
    if (shot?.startsWith("donut")) scrollTo();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scrolls once the card has its data
  }, [shot, all.length]);
  // `?shot=donut-group` opens the first group and shows its first slice's tooltip.
  const shown = useRef(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- demo aid: runs once the slices are in
  useEffect(() => {
    if (shot !== "donut-group" || shown.current || slices.length === 0) return;
    shown.current = true;
    setHover(slices[0]?.key ?? null);
    showAt(slices[0]?.key ?? "", 150, 40, false);
  });

  const click = (slice: Slice) => {
    close();
    setPath((p) => pathAfterClick(p, index, slice.categoryId));
  };
  const back = () => {
    close();
    setPath(pathBack);
  };
  const jump = (slice: Slice) => {
    close();
    onJump(slice);
  };
  const hint = (slice: Slice) => {
    const next = pathAfterClick(path, index, slice.categoryId);
    return next.length > path.length ? s.chartJump.open(slice.name) : s.chartJump.all;
  };
  const onRowKey = (e: KeyboardEvent<HTMLElement>, slice: Slice, i: number) => {
    if (e.key === "Backspace" && path.length > 0) {
      e.preventDefault();
      back();
    } else if ((e.key === "j" || e.key === "J") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      jump(slice);
    } else rowItem(i).onKeyDown(e);
  };

  const tipSlice = tip ? sliceOf(tip.value) : undefined;
  const target = () => {
    const x = focus ?? tipSlice;
    return x ? { name: x.name, onJump: () => jump(x) } : null;
  };

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        label={groupCat ? s.chartJump.insideTitle(pathOf(index, groupCat)) : s.home.donutTitle}
        action={
          groupCat ? (
            <Button variant="outline" className="h-8 rounded-xl px-3" title={s.chartJump.backHint} onClick={back}>
              <ArrowLeft />
              {s.chartJump.back}
            </Button>
          ) : (
            s.periodHome.spentWhen(words.when)
          )
        }
      />
      {all.length === 0 ? (
        <EmptyState compact title={groupCat ? s.periodHome.flowGroupEmpty : s.home.donutEmpty} className="flex-1" />
      ) : (
        <ChartMenu target={target}>
          <div className="flex flex-1 flex-col gap-5">
            <div ref={box} className="relative mx-auto size-48" data-testid="donut">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={slices}
                    dataKey="amount"
                    nameKey="name"
                    innerRadius="72%"
                    outerRadius="100%"
                    paddingAngle={2}
                    cornerRadius={5}
                    stroke="none"
                    startAngle={90}
                    endAngle={-270}
                    {...chartAnimation()}
                    onMouseEnter={(_, i, e) => {
                      const slice = slices[i];
                      if (!slice) return;
                      setHover(slice.key);
                      show(slice.key, e);
                    }}
                    onMouseLeave={() => {
                      setHover(null);
                      leave();
                    }}
                    onClick={(_, i) => {
                      const slice = slices[i];
                      if (slice) click(slice);
                    }}
                    className="cursor-pointer outline-none"
                  >
                    {slices.map((x) => (
                      <Cell
                        key={x.key}
                        fill={x.color}
                        opacity={litSlice && litSlice !== x.key ? 0.3 : 1}
                        className="outline-none transition-opacity"
                      />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-9 text-center" aria-live="polite">
                {focus ? (
                  <>
                    <span className="flex max-w-full items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: focus.color }} />
                      <span className="truncate">{focus.key === "other" ? s.periodHome.donutOther(otherKeys.length) : focus.name}</span>
                    </span>
                    {focus.amount < 0 ? (
                      <MoneyBack amount={focus.amount} className="mt-1 text-xl tracking-tight" />
                    ) : (
                      <Money amount={focus.amount} decimals={false} className="mt-1 text-xl tracking-tight" />
                    )}
                    <span className="mt-0.5 text-xs text-muted-foreground tabular-nums">{share(focus.amount)}</span>
                  </>
                ) : total < 0 ? (
                  <MoneyBack amount={total} className="text-2xl tracking-tight" />
                ) : (
                  <>
                    <Money amount={total} decimals={false} className="text-2xl tracking-tight" />
                    <span className="mt-0.5 text-xs text-muted-foreground">{s.home.donutCenter}</span>
                  </>
                )}
              </div>
              {tip && tipSlice && (
                <TipPopup tip={tip} onEnter={keep} onLeave={leave}>
                  <JumpTooltip
                    title={tipSlice.key === "other" ? s.periodHome.donutOther(otherKeys.length) : tipSlice.name}
                    rows={[{ key: "amount", label: share(tipSlice.amount), amount: tipSlice.amount, color: tipSlice.color, strong: true }]}
                    note={hint(tipSlice)}
                    onJump={() => jump(tipSlice)}
                  />
                </TipPopup>
              )}
            </div>

            <ul ref={rowList} className="-mx-2 max-h-72 space-y-0.5 overflow-y-auto">
              {all.map((x, i) => (
                <li key={x.key}>
                  <button
                    type="button"
                    {...rowItem(i)}
                    title={hint(x)}
                    onClick={() => click(x)}
                    onKeyDown={(e) => onRowKey(e, x, i)}
                    onMouseEnter={() => setHover(x.key)}
                    onMouseLeave={() => setHover(null)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-start text-sm transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50",
                      hover && !litRows.has(x.key) && "opacity-55",
                      hover && litRows.has(x.key) && "bg-accent/60",
                    )}
                  >
                    <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: x.color }} />
                    <span className="flex w-5 shrink-0 justify-center text-[15px] leading-none text-muted-foreground">
                      {x.emoji ?? (x.categoryId === null ? <Tag className="size-3.5" /> : <Ellipsis className="size-3.5" />)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{x.name}</span>
                    {x.amount < 0 ? (
                      <MoneyBack amount={x.amount} className="text-[15px]" />
                    ) : (
                      <Money amount={x.amount} decimals={false} className="text-[15px]" />
                    )}
                    <span className="w-9 text-end text-xs text-muted-foreground tabular-nums">{share(x.amount)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </ChartMenu>
      )}
    </Card>
  );
}

/** Demo screenshots: `?shot=donut-group` opens the biggest group that holds others. */
function demoPath(shot: string | null, summary: PeriodSummary, index: CategoryIndex): number[] {
  if (shot !== "donut-group") return [];
  const first = summary.donut.ring.find((g) => g.categoryId != null && (index.children.get(g.categoryId)?.length ?? 0) > 0);
  return first?.categoryId == null ? [] : [first.categoryId];
}
