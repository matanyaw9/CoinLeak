// Reads one cell of a bank file as a day or as money (spec 72). Money becomes
// integer agorot here, read digit by digit, never through a float.

import type { Agorot, DateOrder, IsoDate } from "@shared/types";
import { isIsoDate } from "../ledger/dates";

/** Invisible right-to-left and left-to-right marks that Hebrew bank files are full of. */
const DIRECTION_MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/** A cell's text without direction marks, its spaces collapsed. */
export function cellText(cell: string): string {
  return cell.replace(DIRECTION_MARKS, "").replace(/\s+/g, " ").trim();
}

/**
 * "2026-03-05", "5/3/26", "05.03.2026 14:00" or "05-03-2026" as YYYY-MM-DD.
 * `order` says which of the first two numbers is the day. Null when it is no day.
 */
export function parseDateCell(cell: string, order: DateOrder): IsoDate | null {
  const text = cellText(cell).replace(/[ T]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?$/, "");
  let year: number, month: number, day: number;
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (iso) {
    [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else {
    const m = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})$/.exec(text);
    if (!m) return null;
    const [first, second] = [Number(m[1]), Number(m[3])];
    [day, month] = order === "dmy" ? [first, second] : [second, first];
    year = m[4]?.length === 2 ? 2000 + Number(m[4]) : Number(m[4]);
  }
  if (year < 1990 || year > 2100) return null;
  const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isIsoDate(date) ? date : null;
}

/** The order a value makes certain: a first number above 12 is a day, a second one is too. */
export function certainDateOrder(cell: string): DateOrder | null {
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(cellText(cell));
  if (!m) return null;
  if (Number(m[1]) > 12) return "dmy";
  return Number(m[2]) > 12 ? "mdy" : null;
}

// Shekel marks only: a dollar or euro amount must not be stored as shekels.
const CURRENCY = /₪|ש"ח|ש״ח|\bNIS\b|\bILS\b/gi;

/**
 * "1,234.50", "-50", "50-", "(50)" or "₪ 50" to agorot. Commas only between
 * thousands, so "12,5" is refused rather than read as 125. Null when it is not
 * an amount of at most two decimals.
 */
export function parseMoneyCell(cell: string): Agorot | null {
  let text = cellText(cell).replace(CURRENCY, "").replace(/\s/g, "").replace(/−/g, "-");
  let negative = false;
  const bracketed = /^\((.*)\)$/.exec(text);
  if (bracketed) {
    negative = true;
    text = bracketed[1] as string;
  }
  const sign = /^([-+])|([-+])$/.exec(text);
  if (sign) {
    if (bracketed) return null;
    negative = (sign[1] ?? sign[2]) === "-";
    text = sign[1] ? text.slice(1) : text.slice(0, -1);
  }
  const m = /^(\d{1,3}(?:,\d{3})+|\d*)(?:\.(\d*))?$/.exec(text);
  if (!m || (!m[1] && !m[2])) return null;
  const fraction = (m[2] ?? "").replace(/0+$/, "");
  if (fraction.length > 2) return null;
  const agorot = Number((m[1] ?? "").replace(/,/g, "") || "0") * 100 + Number(fraction.padEnd(2, "0") || "0");
  if (!Number.isSafeInteger(agorot)) return null;
  return negative && agorot > 0 ? -agorot : agorot;
}
