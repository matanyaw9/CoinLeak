// Reads a Splitwise group export (spec 65): what one person paid minus their
// share, per expense, and who else was in it. A file that does not add up is
// refused whole.

import { CodedError } from "@shared/errors";
import type { Agorot, IsoDate, SharedPerson } from "@shared/types";
import { isIsoDate } from "../ledger/dates";
import { readCsv } from "./csv";

export interface SharedExpense {
  /** `payment` is a settle-up: it moves a debt and is no spending. */
  kind: "expense" | "payment";
  date: IsoDate;
  /** Empty for a settle-up, whose text names people. */
  description: string;
  /** Splitwise's own name for it, "Dining out". */
  category: string;
  /** The whole bill, in hundredths of `currency`. */
  cost: number;
  currency: string;
  /** What I paid minus my share, in hundredths of `currency`. */
  net: number;
  /** What I paid; null when the file cannot say. */
  paid: number | null;
  /** The others in it. */
  people: SharedPerson[];
}

export interface SplitwiseFile {
  /** The day the file was made, from its last lines. */
  exportedOn: IsoDate | null;
  /** The person columns, for "Which one is you?". */
  people: string[];
  /** Every expense `person` is part of. */
  expensesOf(person: string): SharedExpense[];
  /** Expenses in the file that do not involve `person`. */
  notInvolving(person: string): number;
  /** What `person` is owed (above zero) or owes, per currency. */
  balanceOf(person: string): Map<string, Agorot>;
}

interface Row {
  date: string;
  description: string;
  category: string;
  cost: number;
  currency: string;
  nets: number[];
}

const COLUMNS = ["Date", "Description", "Category", "Cost", "Currency"];

function refuse(): never {
  throw new CodedError("FILE_NOT_SPLITWISE");
}

/** "-12.5" is -1250. Read from the text, never through a float. */
function hundredths(text: string): number {
  const m = /^(-?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return refuse();
  const size = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  return m[1] && size > 0 ? -size : size;
}

const sum = (numbers: number[]): number => numbers.reduce((a, n) => a + n, 0);

export function readSplitwise(text: string): SplitwiseFile {
  const [header, ...lines] = readCsv(text) ?? refuse();
  if (!header || COLUMNS.some((name, i) => header[i] !== name)) return refuse();
  const people = header.slice(COLUMNS.length);
  if (people.length === 0 || people.some((p) => p.trim() === "") || new Set(people).size < people.length) return refuse();

  const rows: Row[] = [];
  const totals = new Map<string, number[]>();
  let exportedOn: IsoDate | null = null;
  for (const line of lines) {
    if (line.length !== header.length) return refuse();
    const [date = "", description = "", category = "", cost = "", currency = ""] = line;
    const nets = line.slice(COLUMNS.length).map(hundredths);
    if (!/^[A-Z]{3}$/.test(currency)) return refuse();
    // A total has no cost. Its words may be translated, so they are not read.
    if (cost.trim() === "") {
      if (totals.has(currency)) return refuse();
      totals.set(currency, nets);
      if (isIsoDate(date)) exportedOn = date;
      continue;
    }
    if (!isIsoDate(date)) return refuse();
    rows.push({ date, description: description.trim(), category: category.trim(), cost: hundredths(cost), currency, nets });
  }
  checkAddsUp(rows, totals, people.length);

  const column = (person: string): number => {
    const at = people.indexOf(person);
    return at === -1 ? refuse() : at;
  };
  // Zero is also someone who paid exactly their share; the file cannot tell, and either way nothing changes hands.
  const involves = (row: Row, me: number) => row.nets[me] !== 0;
  return {
    exportedOn,
    people,
    expensesOf(person) {
      const me = column(person);
      return rows.filter((r) => involves(r, me)).map((r) => expenseFor(r, me, people));
    },
    notInvolving(person) {
      const me = column(person);
      return rows.filter((r) => !involves(r, me)).length;
    },
    balanceOf(person) {
      const me = column(person);
      return new Map([...totals].map(([currency, nets]) => [currency, nets[me] ?? 0]));
    },
  };
}

/** Each expense sums to zero (each person's share may be rounded by one), and each column to its currency's total. */
function checkAddsUp(rows: Row[], totals: Map<string, number[]>, people: number): void {
  if (rows.some((r) => Math.abs(sum(r.nets)) > people || !totals.has(r.currency))) return refuse();
  for (const [currency, total] of totals) {
    const mine = rows.filter((r) => r.currency === currency);
    if (total.some((t, i) => sum(mine.map((r) => r.nets[i] ?? 0)) !== t)) return refuse();
  }
}

function expenseFor(row: Row, me: number, people: string[]): SharedExpense {
  const net = row.nets[me] ?? 0;
  const payment = row.category === "Payment";
  const owed = row.nets.filter((n) => n > 0);
  // The only one owed money paid the whole bill. When several are owed all of
  // it together, none of them has a share, so each paid what they are owed.
  const paid = net <= 0 ? null : owed.length === 1 ? row.cost : sum(owed) === row.cost ? net : null;
  return {
    kind: payment ? "payment" : "expense",
    date: row.date,
    description: payment ? "" : row.description,
    category: row.category,
    cost: row.cost,
    currency: row.currency,
    net,
    paid,
    people: people.flatMap((name, i) => (i !== me && row.nets[i] ? [{ name, net: row.nets[i] }] : [])),
  };
}
