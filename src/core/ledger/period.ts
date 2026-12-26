// Summaries for any range of days (spec 16): totals, categories (rolled up
// through three levels, spec 34), the spending series and the period before,
// and this month's money left. Month summaries are these over a month's
// days, so both always agree. Days are `YYYY-MM-DD`, both ends included.

import type { SQLInputValue } from "node:sqlite";
import type {
  Agorot,
  AverageCurve,
  DateRange,
  Donut,
  GroupAmount,
  IsoDate,
  IsoMonth,
  PeriodCurve,
  PeriodSummary,
  PeriodTrend,
  SeriesBucket,
  SeriesPoint,
  SpendingComparison,
  SummedCurve,
  TrendBar,
  ThisMonth,
  TrendPoint,
} from "@shared/types";
import type { Db } from "../db";
import { addMonths, dayNumber, isIsoDate, israelMonth, monthBounds, toIsoDate } from "./dates";
import { averageCurve, averageMonths, firstMonth, monthAverage, monthWindow, rangeOfMonths } from "./average";
import { LEDGER_SQL, SPENDING_FLOWS_SQL } from "./flow";
import { check, isId } from "./validate";

const WITH_LEDGER = `WITH ledger AS (${LEDGER_SQL})`;
export const NEEDS_REVIEW_SQL = "(ledger.flag_uncategorized OR ledger.flag_possible_card_bill OR ledger.flag_gone OR ledger.flag_shared_payment)";

/** Thirty years of days keeps one request bounded. */
const MAX_DAYS = 366 * 30;
/** Enough for "top categories" plus a few more. */
const MAX_CURVES = 30;
/** Added up into one curve (spec 38), so as many as a full category tree holds. */
export const MAX_SUMMED = 500;
const MIN_TREND_MONTHS = 3;

// ---- Ranges and buckets ----

export function assertRange(range: unknown): asserts range is DateRange {
  check(typeof range === "object" && range !== null);
  const { from, to } = range as Partial<DateRange>;
  check(isIsoDate(from) && isIsoDate(to) && from <= to);
  check(dayNumber(to) - dayNumber(from) < MAX_DAYS);
}

const shiftDay = (date: IsoDate, n: number): IsoDate => toIsoDate(dayNumber(date) + n);
const lengthOf = (r: DateRange): number => dayNumber(r.to) - dayNumber(r.from) + 1;

/** The month's days as a range. */
export function monthRange(month: IsoMonth): DateRange {
  const { from, until } = monthBounds(month);
  return { from, to: shiftDay(until, -1) };
}

/** Today in Israel time. */
export function israelToday(now: Date): IsoDate {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function bucketFor(range: DateRange): SeriesBucket {
  const days = lengthOf(range);
  return days <= 62 ? "day" : days <= 366 ? "week" : "month";
}

/** Days, 7-day weeks from the range's first day, or calendar months; the last may be short. */
export function bucketsOf(range: DateRange, bucket: SeriesBucket): DateRange[] {
  const out: DateRange[] = [];
  for (let from = range.from; from <= range.to; ) {
    let to =
      bucket === "day"
        ? from
        : bucket === "week"
          ? shiftDay(from, 6)
          : shiftDay(monthBounds(from.slice(0, 7)).until, -1);
    if (to > range.to) to = range.to;
    out.push({ from, to });
    from = shiftDay(to, 1);
  }
  return out;
}

/** How many whole calendar months the range is, or 0 when it is not. */
function wholeMonths(range: DateRange): number {
  if (!range.from.endsWith("-01") || !shiftDay(range.to, 1).endsWith("-01")) return 0;
  const index = (d: IsoDate) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  return index(range.to) - index(range.from) + 1;
}

/** The same number of whole months before, else the same number of days just before. */
export function previousRange(range: DateRange): DateRange {
  const to = shiftDay(range.from, -1);
  const months = wholeMonths(range);
  if (months > 0) return { from: `${addMonths(range.from.slice(0, 7), -months)}-01`, to };
  return { from: shiftDay(range.from, -lengthOf(range)), to };
}


// ---- Sums over [from, until) ----

/**
 * Which rows a sum looks at: all (undefined), uncategorized (null), a
 * category with everything under it (its children and grandchildren, spec
 * 34), or a row matching any of a list of those (spec 38). A row counts
 * once even when the list overlaps.
 */
type Match = number | null | undefined | (number | null)[];

function whereSql(match: Match): { sql: string; params: SQLInputValue[] } {
  if (match === undefined) return { sql: "", params: [] };
  const list = Array.isArray(match) ? match : [match];
  const ids = list.filter((id) => id !== null);
  const any: string[] = [];
  if (list.includes(null)) any.push("ledger.category_id IS NULL");
  if (ids.length > 0) {
    const marks = ids.map(() => "?").join(", ");
    any.push(
      `ledger.category_id IN (${marks})`,
      `ledger.category_parent_id IN (${marks})`,
      `ledger.category_grandparent_id IN (${marks})`,
    );
  }
  // An empty list matches nothing.
  return { sql: ` AND (${any.join(" OR ") || "0"})`, params: [...ids, ...ids, ...ids] };
}

export interface Totals {
  income: Agorot;
  spending: Agorot;
  transfers: Agorot;
  needsReview: number;
}

export function totals(db: Db, from: IsoDate, until: IsoDate): Totals {
  return db
    .prepare(
      `${WITH_LEDGER} SELECT
         COALESCE(SUM(CASE WHEN ledger.flow = 'income' THEN ledger.counted END), 0) AS income,
         COALESCE(-SUM(CASE WHEN ledger.flow IN ${SPENDING_FLOWS_SQL} THEN ledger.counted END), 0) AS spending,
         COALESCE(-SUM(CASE WHEN ledger.flow = 'transfer' THEN ledger.counted END), 0) AS transfers,
         COALESCE(SUM(${NEEDS_REVIEW_SQL}), 0) AS needsReview
       FROM ledger WHERE ledger.date >= ? AND ledger.date < ?`,
    )
    .get(from, until) as unknown as Totals;
}

type CategoryAmount = { categoryId: number | null; amount: Agorot; count: number };

export function spendingByCategory(db: Db, from: IsoDate, until: IsoDate, match?: Match): CategoryAmount[] {
  const w = whereSql(match);
  return db
    .prepare(
      `${WITH_LEDGER} SELECT ledger.category_id AS categoryId, -SUM(ledger.counted) AS spent, COUNT(*) AS count
       FROM ledger
       WHERE ledger.date >= ? AND ledger.date < ? AND ledger.flow IN ${SPENDING_FLOWS_SQL}${w.sql}
       GROUP BY ledger.category_id
       ORDER BY spent DESC, ledger.category_id IS NULL, ledger.category_id`,
    )
    .all(from, until, ...w.params)
    .map((r) => ({ categoryId: r.categoryId as number | null, amount: r.spent as number, count: r.count as number }));
}

/** Spending rolled up to top-level categories (null: uncategorized). */
export function spendingByParent(db: Db, from: IsoDate, until: IsoDate): CategoryAmount[] {
  return db
    .prepare(
      `${WITH_LEDGER} SELECT ledger.category_root_id AS categoryId,
         -SUM(ledger.counted) AS spent, COUNT(*) AS count
       FROM ledger
       WHERE ledger.date >= ? AND ledger.date < ? AND ledger.flow IN ${SPENDING_FLOWS_SQL}
       GROUP BY 1
       ORDER BY spent DESC, categoryId IS NULL, categoryId`,
    )
    .all(from, until)
    .map((r) => ({ categoryId: r.categoryId as number | null, amount: r.spent as number, count: r.count as number }));
}

/**
 * Every category's spending with everything under it (spec 34): a row counts
 * for its own category, its parent and its grandparent. Uncategorized rows
 * are left out.
 */
export function spendingUnder(db: Db, from: IsoDate, until: IsoDate): PeriodSummary["spendingUnder"] {
  return db
    .prepare(
      `${WITH_LEDGER}, spent AS (
         SELECT ledger.category_id, ledger.category_parent_id, ledger.category_grandparent_id, ledger.counted AS amount FROM ledger
         WHERE ledger.date >= ? AND ledger.date < ? AND ledger.flow IN ${SPENDING_FLOWS_SQL}
       )
       SELECT id AS categoryId, -SUM(amount) AS spent, COUNT(*) AS count FROM (
                   SELECT category_id AS id, amount FROM spent
         UNION ALL SELECT category_parent_id, amount FROM spent
         UNION ALL SELECT category_grandparent_id, amount FROM spent
       )
       WHERE id IS NOT NULL
       GROUP BY id
       ORDER BY spent DESC, id`,
    )
    .all(from, until)
    .map((r) => ({ categoryId: r.categoryId as number, amount: r.spent as number, count: r.count as number }));
}

/**
 * One level at a time (spec 34): a category's spending split by its direct
 * children, each with everything under it, plus the category's own rows
 * under the category's own id. Charts drill down with this.
 */
export function spendingByChild(db: Db, from: IsoDate, until: IsoDate, categoryId: number): CategoryAmount[] {
  const w = whereSql(categoryId);
  return db
    .prepare(
      `${WITH_LEDGER} SELECT
         CASE
           WHEN ledger.category_id = ? THEN ledger.category_id
           WHEN ledger.category_parent_id = ? THEN ledger.category_id
           ELSE ledger.category_parent_id
         END AS categoryId,
         -SUM(ledger.counted) AS spent, COUNT(*) AS count
       FROM ledger
       WHERE ledger.date >= ? AND ledger.date < ? AND ledger.flow IN ${SPENDING_FLOWS_SQL}${w.sql}
       GROUP BY 1
       ORDER BY spent DESC, categoryId`,
    )
    .all(categoryId, categoryId, from, until, ...w.params)
    .map((r) => ({ categoryId: r.categoryId as number, amount: r.spent as number, count: r.count as number }));
}

/** Spending per day with any spending, oldest first. */
function spentByDate(db: Db, range: DateRange, match: Match): { date: IsoDate; spent: Agorot }[] {
  const w = whereSql(match);
  return db
    .prepare(
      `${WITH_LEDGER} SELECT ledger.date AS date, -SUM(ledger.counted) AS spent FROM ledger
       WHERE ledger.date >= ? AND ledger.date <= ? AND ledger.flow IN ${SPENDING_FLOWS_SQL}${w.sql}
       GROUP BY ledger.date ORDER BY ledger.date`,
    )
    .all(range.from, range.to, ...w.params) as { date: IsoDate; spent: Agorot }[];
}

/** Cumulative spending at the end of each bucket. With `today`, buckets that start after it are left out. */
function cumulative(days: { date: IsoDate; spent: Agorot }[], buckets: DateRange[], today?: IsoDate): SeriesPoint[] {
  let running = 0;
  let i = 0;
  const points: SeriesPoint[] = [];
  for (const b of buckets) {
    if (today !== undefined && b.from > today) break;
    while (i < days.length && (days[i] as { date: IsoDate }).date <= b.to) running += (days[i++] as { spent: Agorot }).spent;
    points.push({ from: b.from, to: b.to, amount: running });
  }
  return points;
}

function seriesOf(db: Db, range: DateRange, bucket: SeriesBucket, match: Match, today?: IsoDate) {
  const days = spentByDate(db, range, match);
  return { days, series: cumulative(days, bucketsOf(range, bucket), today) };
}

// ---- Home's donut and month bars, ready to draw (spec 44) ----

/** Groups smaller than this share of the ring fold into "Other", past this many slices too. */
const RING_MIN_SHARE = 0.04;
const RING_MAX_SLICES = 7;
/** The month bars colour this many of the biggest groups. */
const BAR_GROUPS = 6;

const sumOf = (list: GroupAmount[]): Agorot => list.reduce((sum, g) => sum + g.amount, 0);

/** `byParent` is largest first, so money back ends up last in the list. */
function donutOf(byParent: GroupAmount[]): Donut {
  const groups = byParent.map(({ categoryId, amount }) => ({ categoryId, amount }));
  // The ring cannot draw money back, so it holds only what is above zero.
  const positive = groups.filter((g) => g.amount > 0);
  const ringTotal = sumOf(positive);
  const big = positive.filter((g, i) => i < RING_MAX_SLICES - 1 && g.amount >= ringTotal * RING_MIN_SHARE);
  const rest = positive.slice(big.length);
  // One small group alone is no reason for "Other".
  if (rest.length <= 1) return { groups, ring: positive, other: null, ringTotal };
  return { groups, ring: big, other: { categoryIds: rest.map((g) => g.categoryId), amount: sumOf(rest) }, ringTotal };
}

/**
 * The all-spending bars' groups: the biggest over these months, and every
 * group with money back in some month, so that it has a name to show it
 * under. The others fold into "Other".
 */
function trendGroups(points: TrendPoint[]): Pick<PeriodTrend, "groups" | "hasOther"> {
  const net = new Map<number | null, Agorot>();
  const moved = new Set<number | null>();
  const gaveBack = new Set<number | null>();
  for (const g of points.flatMap((p) => p.byParent)) {
    net.set(g.categoryId, (net.get(g.categoryId) ?? 0) + g.amount);
    if (g.amount !== 0) moved.add(g.categoryId);
    if (g.amount < 0) gaveBack.add(g.categoryId);
  }
  const ranked = [...net].filter(([id]) => moved.has(id)).sort((a, b) => b[1] - a[1]);
  const groups = ranked.filter(([id], i) => i < BAR_GROUPS || gaveBack.has(id)).map(([id]) => id);
  return { groups, hasOther: ranked.length > groups.length };
}

/** One bar. With `shown`, amounts of other groups go into `other`. */
function barOf(amounts: GroupAmount[], shown: Set<number | null> | null): TrendBar {
  const bar: TrendBar = { parts: [], other: 0, drawn: 0, back: [] };
  for (const g of amounts) {
    if (g.amount < 0) {
      bar.back.push(g);
    } else if (g.amount > 0) {
      if (!shown || shown.has(g.categoryId)) bar.parts.push(g);
      else bar.other += g.amount;
      bar.drawn += g.amount;
    }
  }
  return bar;
}

// ---- What the window asks for ----

export function periodSummary(db: Db, args: DateRange, opts: { now?: Date } = {}): PeriodSummary {
  assertRange(args);
  const range = { from: args.from, to: args.to };
  const today = israelToday(opts.now ?? new Date());
  const until = shiftDay(range.to, 1);
  const t = totals(db, range.from, until);
  const bucket = bucketFor(range);
  const { series } = seriesOf(db, range, bucket, undefined, today);
  const byParent = spendingByParent(db, range.from, until);

  const before = previousRange(range);
  const prev = seriesOf(db, before, bucket, undefined);
  const prevSpending = prev.series.at(-1)?.amount ?? 0;
  const inProgress = range.from <= today && today <= range.to;
  // By the same point: as many days into the previous period as today is into this one.
  const sameDay = shiftDay(before.from, dayNumber(today) - dayNumber(range.from));
  const sameTime = inProgress
    ? prev.days.filter((d) => d.date <= sameDay).reduce((a, d) => a + d.spent, 0)
    : range.to < today
      ? prevSpending
      : 0;

  return {
    from: range.from,
    to: range.to,
    income: t.income,
    spending: t.spending,
    transfers: t.transfers,
    needsReview: t.needsReview,
    byCategory: spendingByCategory(db, range.from, until),
    byParent,
    donut: donutOf(byParent),
    spendingUnder: spendingUnder(db, range.from, until),
    bucket,
    series,
    inProgress,
    previous: { ...before, spending: prevSpending, sameTime, series: prev.series },
    // Income minus spending: money moved to savings is shown next to it, not taken off (owner, 2026-12-06).
    left: t.income - t.spending,
    comparison: compareSpending(t.spending, sameTime),
    average: monthAverageCurve(db, range, undefined, opts.now),
  };
}

/** Under 2% apart counts as "about the same" on Home. */
export function compareSpending(spending: Agorot, base: Agorot): SpendingComparison {
  const change = spending - base;
  return { base, change, aboutSame: Math.abs(change) < base * 0.02 };
}

/** A month's spending by top-level category, without the row counts. */
function parentsOf(db: Db, from: IsoDate, until: IsoDate): TrendPoint["byParent"] {
  return spendingByParent(db, from, until).map(({ categoryId, amount }) => ({ categoryId, amount }));
}

/** One month of the trend: spending by category. */
export function trendPoint(db: Db, month: IsoMonth): TrendPoint {
  const { from, until } = monthBounds(month);
  const t = totals(db, from, until);
  const byCategory = spendingByCategory(db, from, until).map(({ categoryId, amount }) => ({ categoryId, amount }));
  return { month, income: t.income, spending: t.spending, byCategory, byParent: parentsOf(db, from, until) };
}

/**
 * One month of the trend for chosen categories: one entry per id, in the
 * order asked, each with everything under it (null is uncategorized), and
 * `parts` one level down: by direct child, plus the category's own rows.
 * `spending` is their sum, so the ids should not overlap.
 */
function chosenTrendPoint(db: Db, month: IsoMonth, categoryIds: (number | null)[]): TrendPoint {
  const { from, until } = monthBounds(month);
  const t = totals(db, from, until);
  const parts: TrendPoint["parts"] = [];
  const byCategory = categoryIds.map((categoryId) => {
    const rows =
      categoryId === null ? spendingByCategory(db, from, until, null) : spendingByChild(db, from, until, categoryId);
    for (const r of rows) parts.push({ categoryId: r.categoryId, amount: r.amount });
    return { categoryId, amount: rows.reduce((sum, r) => sum + r.amount, 0) };
  });
  const spending = byCategory.reduce((sum, c) => sum + c.amount, 0);
  return { month, income: t.income, spending, byCategory, byParent: parentsOf(db, from, until), parts };
}

/** The months the range covers, never past this month, padded back to at least three. */
export function periodTrend(
  db: Db,
  args: DateRange & { categoryIds?: (number | null)[] },
  opts: { now?: Date } = {},
): TrendPoint[] {
  assertRange(args);
  const { categoryIds } = args;
  if (categoryIds !== undefined) {
    check(Array.isArray(categoryIds) && categoryIds.length <= MAX_CURVES);
    check(categoryIds.every((id) => id === null || isId(id)));
    check(new Set(categoryIds).size === categoryIds.length);
  }
  const thisMonth = israelMonth(opts.now ?? new Date());
  const first = args.from.slice(0, 7);
  let last = args.to.slice(0, 7);
  if (last > thisMonth) last = thisMonth < first ? first : thisMonth;
  const index = (m: IsoMonth) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
  const count = Math.max(MIN_TREND_MONTHS, index(last) - index(first) + 1);
  const months = Array.from({ length: count }, (_, i) => addMonths(last, i - count + 1));
  return months.map((m) => (categoryIds ? chosenTrendPoint(db, m, categoryIds) : trendPoint(db, m)));
}

/** One curve: cumulative spending per bucket this period (to today), the period before (full), and the average month. */
function curveOf(db: Db, range: DateRange, match: Match, now: Date | undefined): Omit<PeriodCurve, "categoryId"> {
  const bucket = bucketFor(range);
  return {
    bucket,
    series: seriesOf(db, range, bucket, match, israelToday(now ?? new Date())).series,
    previous: seriesOf(db, previousRange(range), bucket, match).series,
    average: monthAverageCurve(db, range, match, now),
  };
}

/** One curve per category, in the order asked. */
export function periodCurves(
  db: Db,
  args: DateRange & { categoryIds: (number | null)[] },
  opts: { now?: Date } = {},
): PeriodCurve[] {
  assertRange(args);
  const { categoryIds } = args;
  check(Array.isArray(categoryIds) && categoryIds.length <= MAX_CURVES);
  check(categoryIds.every((id) => id === null || isId(id)));
  const range = { from: args.from, to: args.to };
  return categoryIds.map((categoryId) => ({ categoryId, ...curveOf(db, range, categoryId, opts.now) }));
}

/**
 * The chosen categories added up into one curve (spec 38): a row counts
 * when its category is any of them or under any of them, and only once.
 */
export function periodCurveSum(
  db: Db,
  args: DateRange & { categoryIds: (number | null)[] },
  opts: { now?: Date } = {},
): SummedCurve {
  assertRange(args);
  const { categoryIds } = args;
  check(Array.isArray(categoryIds) && categoryIds.length > 0 && categoryIds.length <= MAX_SUMMED);
  check(categoryIds.every((id) => id === null || isId(id)));
  check(new Set(categoryIds).size === categoryIds.length);
  const range = { from: args.from, to: args.to };
  return { categoryIds: [...categoryIds], ...curveOf(db, range, categoryIds, opts.now) };
}

/**
 * The bars, ready to draw (spec 44), with the average month over their full
 * months (spec 26), with the same categories.
 */
export function periodTrendWithAverage(
  db: Db,
  args: DateRange & { categoryIds?: (number | null)[] },
  opts: { now?: Date } = {},
): PeriodTrend {
  const points = periodTrend(db, args, opts);
  const thisMonth = israelMonth(opts.now ?? new Date());
  const counted = new Set(averageMonths(points.map((p) => p.month), thisMonth, firstMonth(db)));
  const average = monthAverage(points.filter((p) => counted.has(p.month)).map((p) => ({ month: p.month, spending: p.spending })));
  if (args.categoryIds !== undefined) {
    return { points, average, groups: [], hasOther: false, bars: points.map((p) => barOf(p.parts ?? [], null)) };
  }
  const { groups, hasOther } = trendGroups(points);
  const shown = new Set(groups);
  return { points, average, groups, hasOther, bars: points.map((p) => barOf(p.byParent, shown)) };
}

/**
 * The average month's curve for a one-month range (spec 26), over the full
 * months of the bars' 12-month window. Null for other ranges, or with fewer
 * than 2 such months.
 */
function monthAverageCurve(db: Db, range: DateRange, match: Match, now: Date | undefined): AverageCurve | null {
  if (wholeMonths(range) !== 1) return null;
  const thisMonth = israelMonth(now ?? new Date());
  const months = averageMonths(monthWindow(range.from.slice(0, 7), thisMonth), thisMonth, firstMonth(db));
  if (months.length === 0) return null;
  return averageCurve(spentByDate(db, rangeOfMonths(months), match), months, bucketsOf(range, "day"));
}

/**
 * Money left this calendar month in Israel time (spec 22): income received
 * minus spending (money moved to savings is shown next to it, not taken off:
 * owner, 2026-12-13), over the whole month like every month total, and
 * how much that leaves per day from today to the month's end, today included,
 * rounded down to whole shekels.
 */
export function thisMonth(db: Db, opts: { now?: Date } = {}): ThisMonth {
  const today = israelToday(opts.now ?? new Date());
  const month = today.slice(0, 7);
  const { from, until } = monthBounds(month);
  const t = totals(db, from, until);
  const left = t.income - t.spending;
  const daysLeft = dayNumber(until) - dayNumber(today);
  const perDay = left > 0 ? Math.floor(left / daysLeft / 100) * 100 : null;
  return { month, today, income: t.income, spending: t.spending, transfers: t.transfers, left, daysLeft, perDay };
}
