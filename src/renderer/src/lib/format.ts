// Display formatting for the window: money through the shared formatIls,
// dates in the Israeli day-month order. No money logic lives here.

import type { Agorot, IsoDate, IsoMonth, TransactionRow } from "@shared/types";
import { formatIls } from "@shared/money";
import { s } from "@/strings";
import { parseDate, parseMonth, toIsoDate } from "./month";

const BIDI_MARKS = /[‎‏]/g;

/**
 * formatIls speaks Hebrew number style, which wraps the text in bidi marks.
 * The English window is left to right, so the marks only nudge spacing.
 */
export function ils(amount: Agorot, opts: { sign?: boolean; decimals?: boolean } = {}): string {
  return formatIls(amount, opts).replace(BIDI_MARKS, "");
}

const LOCALE = "en-IL";

const monthLong = new Intl.DateTimeFormat(LOCALE, { month: "long", year: "numeric" });
const monthName = new Intl.DateTimeFormat(LOCALE, { month: "long" });
const monthShort = new Intl.DateTimeFormat(LOCALE, { month: "short" });
const dayLong = new Intl.DateTimeFormat(LOCALE, { weekday: "long", day: "numeric", month: "long" });
const dayShort = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "long" });
const time = new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit", hour12: false });

const monthDate = (m: IsoMonth) => {
  const { year, month } = parseMonth(m);
  return new Date(year, month - 1, 1);
};

/** "November 2026" */
export const formatMonth = (m: IsoMonth) => monthLong.format(monthDate(m));
/** "November" */
export const formatMonthName = (m: IsoMonth) => monthName.format(monthDate(m));
/** "Nov" */
export const formatMonthShort = (m: IsoMonth) => monthShort.format(monthDate(m));
/** "Saturday, 7 November" */
export const formatDayLong = (d: IsoDate) => dayLong.format(parseDate(d));
/** "7 November" */
export const formatDayShort = (d: IsoDate) => dayShort.format(parseDate(d));

/** "7 Nov" */
export const formatDayMonth = (d: IsoDate) => `${parseDate(d).getDate()} ${monthShort.format(parseDate(d))}`;

/** "2 hours ago", "yesterday", or a date for anything older than a week. */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const mins = Math.round((now.getTime() - then.getTime()) / 60000);
  if (mins < 1) return s.time.justNow;
  if (mins < 60) return s.time.minutes(mins);
  const hours = Math.round(mins / 60);
  if (hours < 24 && then.getDate() === now.getDate()) return s.time.hours(hours);
  const days = Math.round(hours / 24);
  if (days <= 1) return s.time.yesterday(time.format(then));
  if (days < 7) return s.time.days(days);
  return formatDateNumeric(toIsoDate(then));
}

/** A foreign charge in its own currency, e.g. "$12.99". Minor units in. */
export function formatForeign(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(LOCALE, { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(Math.abs(amount) / 100);
  } catch {
    return `${(Math.abs(amount) / 100).toFixed(2)} ${currency}`;
  }
}

/**
 * A pending purchase abroad that the bank has not priced in shekels yet: it
 * arrives with amount 0, so show what was paid in its own currency instead.
 */
export function awaitingShekels(row: TransactionRow): row is TransactionRow & { originalAmount: number; originalCurrency: string } {
  return (
    // A shared expense waits for its exchange rate the same way (spec 65).
    (row.status === "pending" || row.shared?.kind === "expense") &&
    row.amount === 0 &&
    row.originalAmount != null &&
    // Nothing to convert, such as a shared expense whose share is not known.
    row.originalAmount !== 0 &&
    row.originalCurrency != null &&
    row.originalCurrency.toUpperCase() !== "ILS"
  );
}

/** Share of a total as a whole percent, for legends. */
export function percent(part: number, total: number): string {
  if (total <= 0) return "0%";
  const p = (part / total) * 100;
  return p > 0 && p < 1 ? "<1%" : `${Math.round(p)}%`;
}

/** "05-12-2026": a day in numbers, always day first (F111). */
export function formatDateNumeric(d: IsoDate): string {
  const [y, m, day] = d.split("-");
  return `${day}-${m}-${y}`;
}
