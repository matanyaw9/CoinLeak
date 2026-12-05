// Which categories the trend card shows (spec 16, F43), and what a click on
// it does (spec 48 A, F102). An empty list is all spending. Ticks never overlap,
// so no money is counted twice: ticking a category unticks everything under
// it and everything above it (spec 34).

import type { IsoMonth } from "@shared/types";
import { ancestorsOf, idsUnder, type CategoryIndex, type Slice } from "@/lib/categories";

/** null is uncategorized. */
export type TrendTicks = (number | null)[];

/** Core's limit on ticked categories for the bars (`periodTrend`). */
export const TREND_LIMIT = 30;

export function toggleTick(ticks: TrendTicks, id: number | null, index: CategoryIndex): TrendTicks {
  if (ticks.includes(id)) return ticks.filter((t) => t !== id);

  const c = id === null ? undefined : index.byId.get(id);
  const under = id === null ? [] : idsUnder(index, id);
  const above = c ? ancestorsOf(index, c).map((a) => a.id) : [];
  const overlaps = (t: number | null) => t !== null && (under.includes(t) || above.includes(t));
  return [...ticks.filter((t) => !overlaps(t)), id];
}

/**
 * What a click does (spec 48 A): tick a category (one level down), or go back
 * to all spending. Jumping to Transactions is its own act: for one month or
 * for every month the bars show, filtered to `categories` (each with
 * everything under it; none is all spending).
 */
export type TrendAction =
  | { kind: "tick"; id: number | null }
  | { kind: "all" }
  | { kind: "month"; categories: TrendTicks; month: IsoMonth }
  | { kind: "range"; categories: TrendTicks };

/**
 * A bar segment or a legend name ticks its category: one that holds others
 * shows its children, one that holds none shows only its own bars ("how much
 * on Specialty food each month", owner 2026-12-05). The one shown alone, or an
 * "Other in" segment, goes back to all. A ticked category's own
 * segment ("Other in <name>") holds nothing, though the category does.
 */
export function clickAction(ticks: TrendTicks, index: CategoryIndex, slice: Slice): TrendAction {
  const id = slice.categoryId;
  if (id === undefined || ticks.includes(id)) return { kind: "all" };
  return { kind: "tick", id };
}

/** A legend name's click; null when it would change nothing (all spending, nothing to open). */
export function legendAction(ticks: TrendTicks, index: CategoryIndex, slice: Slice): TrendAction | null {
  const action = clickAction(ticks, index, slice);
  return action.kind === "all" && ticks.length === 0 ? null : action;
}

/** "Jump to transactions" for a segment (one month) or a legend name (`month` null: every month the bars show). */
export function jumpAction(slice: Slice, month: IsoMonth | null): TrendAction {
  const categories = slice.categoryId === undefined ? [] : [slice.categoryId];
  return month === null ? { kind: "range", categories } : { kind: "month", categories, month };
}

/** Jump for a month with no series in view: the chart's own filter, the ticked categories or all spending. */
export function monthAction(ticks: TrendTicks, month: IsoMonth): TrendAction {
  return { kind: "month", categories: [...ticks], month };
}

/** Back one level: a single ticked category goes up to its parent, anything else to all spending. */
export function backTicks(ticks: TrendTicks, index: CategoryIndex): TrendTicks {
  const only = ticks.length === 1 && ticks[0] != null ? index.byId.get(ticks[0]) : undefined;
  return only?.parentId != null ? [only.parentId] : [];
}
