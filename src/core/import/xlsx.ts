// Reads the first sheet of an .xlsx file into rows of cell texts (spec 72). An
// xlsx is a zip of XML, so this is a small zip reader and a small XML reader
// for the few tags needed. A date cell comes out as YYYY-MM-DD.

import { inflateRawSync } from "node:zlib";
import { CodedError } from "@shared/errors";

/** Rows past this are refused, as for a CSV file. */
export const ROWS_MAX = 50_000;
/** A bank file has a dozen columns; anything further right is stray formatting. */
const COLUMNS_MAX = 100;
/** One unpacked part of the zip: a small file must not fill the memory. */
const PART_MAX_BYTES = 100 * 1024 * 1024;

export function readXlsx(bytes: Buffer): string[][] {
  const part = unzip(bytes);
  const workbook = part("xl/workbook.xml") ?? unreadable();
  const strings = sharedStrings(part("xl/sharedStrings.xml"));
  const dateStyles = dateStylesOf(part("xl/styles.xml"));
  // Old Mac files count days from 1904 rather than 1900.
  const from1904 = [...tags(workbook)].some((t) => t.name === "workbookPr" && /^(1|true)$/.test(t.attrs["date1904"] ?? ""));
  const sheet = part(firstSheetPath(workbook, part("xl/_rels/workbook.xml.rels"))) ?? unreadable();
  return sheetRows(sheet, strings, dateStyles, from1904);
}

function unreadable(): never {
  throw new CodedError("IMPORT_UNREADABLE");
}

// ---- Zip ----

/** Answers with a function that unpacks one file of the zip by name, or null. */
function unzip(zip: Buffer): (name: string) => string | null {
  // The list of files is found from the end of the zip, past an optional comment.
  let end = zip.length - 22;
  while (end >= 0 && end > zip.length - 22 - 65_536 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || zip.readUInt32LE(end) !== 0x06054b50) unreadable();

  const entries = new Map<string, { method: number; size: number; offset: number }>();
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== 0x02014b50) unreadable();
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    entries.set(name, { method: zip.readUInt16LE(at + 10), size: zip.readUInt32LE(at + 20), offset: zip.readUInt32LE(at + 42) });
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }

  return (name) => {
    const entry = entries.get(name);
    if (!entry) return null;
    const { method, size, offset } = entry;
    if (offset + 30 > zip.length || zip.readUInt32LE(offset) !== 0x04034b50) unreadable();
    const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
    if (start + size > zip.length) unreadable();
    const data = zip.subarray(start, start + size);
    if (method === 0) return data.toString("utf8");
    if (method !== 8) unreadable();
    try {
      return inflateRawSync(data, { maxOutputLength: PART_MAX_BYTES }).toString("utf8");
    } catch {
      return unreadable();
    }
  };
}

// ---- XML ----

interface Tag {
  /** Without a namespace prefix: `x:row` is `row`. */
  name: string;
  attrs: Record<string, string>;
  closing: boolean;
  /** `<a/>`: there is no closing tag to come. */
  empty: boolean;
  /** The text between the tag before this one and this one. */
  before: string;
}

const TAG = /<!--[\s\S]*?-->|<[?!][^>]*>|<(\/?)([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function* tags(xml: string): Generator<Tag> {
  let last = 0;
  for (const m of xml.matchAll(TAG)) {
    const before = xml.slice(last, m.index);
    last = m.index + m[0].length;
    const name = m[2];
    if (name === undefined) continue;
    const attrs: Record<string, string> = {};
    for (const a of (m[3] ?? "").matchAll(ATTRIBUTE)) attrs[a[1] as string] = decode(a[2] ?? a[3] ?? "");
    yield { name: name.slice(name.indexOf(":") + 1), attrs, closing: m[1] === "/", empty: m[4] === "/", before };
  }
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** XML's entities, and Excel's own `_x000D_` for characters XML cannot hold. */
function decode(text: string): string {
  return text
    .replace(/&(#x?[0-9a-fA-F]+|[a-z]+);/g, (whole, what: string) => {
      if (what[0] !== "#") return NAMED[what] ?? whole;
      const code = what[1] === "x" ? parseInt(what.slice(2), 16) : Number(what.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

// ---- The workbook ----

/** Cells with the same text share it: one entry per `si`, its runs joined. */
function sharedStrings(xml: string | null): string[] {
  const out: string[] = [];
  let text = "";
  // `rPh` holds how to pronounce the text, which is not part of it.
  let phonetic = false;
  for (const t of tags(xml ?? "")) {
    if (t.name === "rPh") phonetic = !t.closing && !t.empty;
    else if (t.name === "t" && t.closing && !phonetic) text += decode(t.before);
    else if (t.name === "si") {
      if (t.closing || t.empty) out.push(text);
      text = "";
    }
  }
  return out;
}

/** Which cell styles show their number as a date. A date is stored as a plain number. */
function dateStylesOf(xml: string | null): Set<number> {
  const own = new Map<number, string>();
  const styles: number[] = [];
  let inCellStyles = false;
  for (const t of tags(xml ?? "")) {
    if (t.name === "numFmt" && !t.closing) own.set(Number(t.attrs["numFmtId"]), t.attrs["formatCode"] ?? "");
    else if (t.name === "cellXfs") inCellStyles = !t.closing && !t.empty;
    else if (t.name === "xf" && inCellStyles && !t.closing) styles.push(Number(t.attrs["numFmtId"] ?? 0));
  }
  const isDate = (id: number): boolean => {
    const code = own.get(id);
    // The built-in date formats have no format text of their own.
    if (code === undefined) return (id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58);
    // Words in quotes, [colors] and escaped characters are not parts of a date.
    return /[dy]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ""));
  };
  return new Set(styles.flatMap((id, style) => (isDate(id) ? [style] : [])));
}

/** The file of the first sheet in the workbook's order. */
function firstSheetPath(workbook: string, rels: string | null): string {
  let id: string | undefined;
  for (const t of tags(workbook)) {
    if (t.name !== "sheet" || t.closing) continue;
    id = Object.entries(t.attrs).find(([name]) => name.endsWith(":id"))?.[1];
    break;
  }
  for (const t of tags(rels ?? "")) {
    const target = t.attrs["Target"];
    if (t.name === "Relationship" && t.attrs["Id"] === id && target) return target.startsWith("/") ? target.slice(1) : `xl/${target}`;
  }
  return "xl/worksheets/sheet1.xml";
}

/** "C7" is the third column: 2. */
function columnOf(reference: string): number {
  let column = 0;
  for (const letter of /^[A-Z]*/.exec(reference)?.[0] ?? "") column = column * 26 + letter.charCodeAt(0) - 64;
  return column - 1;
}

/** Rows are at their own places: an empty row or cell in the middle stays, as "". */
function sheetRows(xml: string, strings: string[], dateStyles: Set<number>, from1904: boolean): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let rowAt = -1;
  let column = -1;
  let type = "";
  let style = 0;
  let value = "";

  const put = () => {
    const text = cellText(type, value, strings, dateStyles.has(style), from1904);
    if (text === "" || column >= COLUMNS_MAX) return;
    while (row.length < column) row.push("");
    row[column] = text;
  };

  for (const t of tags(xml)) {
    if (t.name === "row" && !t.closing) {
      rowAt = t.attrs["r"] ? Number(t.attrs["r"]) - 1 : rowAt + 1;
      row = [];
      column = -1;
      if (t.empty) continue;
    } else if (t.name === "row") {
      if (row.length === 0) continue;
      // Some rows of title and header come above the data.
      if (!(rowAt >= 0 && rowAt < ROWS_MAX + 100)) throw new CodedError("IMPORT_TOO_BIG");
      while (rows.length < rowAt) rows.push([]);
      rows[rowAt] = row;
    } else if (t.name === "c" && !t.closing) {
      column = t.attrs["r"] ? columnOf(t.attrs["r"]) : column + 1;
      type = t.attrs["t"] ?? "n";
      style = Number(t.attrs["s"] ?? 0);
      value = "";
    } else if (t.name === "c") {
      put();
    } else if (t.closing && (t.name === "v" || t.name === "t")) {
      // An inline string can come in several runs.
      value += decode(t.before);
    }
  }
  return rows;
}

function cellText(type: string, value: string, strings: string[], isDate: boolean, from1904: boolean): string {
  if (type === "s") return strings[Number(value)] ?? "";
  if (type === "e") return "";
  if (type !== "n" || value === "") return value;
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  if (isDate) return dayOfSerial(number, from1904);
  // 15 digits drops the noise of a float: 1234.5600000000002 is 1234.56.
  return String(Number(number.toPrecision(15)));
}

/**
 * Excel's day number to YYYY-MM-DD. Day 1 is 1900-01-01, but Excel believes in
 * a 29 February 1900, so from day 61 on the count starts a day earlier.
 */
function dayOfSerial(serial: number, from1904: boolean): string {
  const days = Math.floor(serial) + (from1904 ? 1462 : 0);
  // A time of day alone, or a number far past any date.
  if (days < 1 || days > 2_958_465) return "";
  const start = Date.UTC(1899, 11, days < 61 ? 31 : 30);
  return new Date(start + days * 86_400_000).toISOString().slice(0, 10);
}
