// The add and edit form for cash rows (spec 20) as plain data: what the
// fields hold, how a typed amount becomes agorot, and what is missing.
// Core checks everything again; this only keeps Save honest.
// Spec 54: a third choice, Neither, for money moved between your own pockets.

import { DESCRIPTION_MAX, NOTE_MAX } from "@shared/limits";
import { parseShekels, shekelText } from "@shared/money";
import type { IsoDate, ManualTransactionInput, TransactionRow } from "@shared/types";

// The dialog and the note editor read these from here.
export { DESCRIPTION_MAX, NOTE_MAX };

/** `neither`: the money leaves the wallet but is not spending or income. */
export type Direction = "out" | "in" | "neither";

/** Says whether a category is one of the "Between my pockets" ones. */
export type IsTransfer = (categoryId: number) => boolean;

export interface ManualForm {
  date: IsoDate;
  /** As typed, in shekels: "45", "12.5", "1,200.90". */
  amount: string;
  direction: Direction;
  description: string;
  categoryId: number | null;
  note: string;
}

export function emptyForm(today: IsoDate): ManualForm {
  return { date: today, amount: "", direction: "out", description: "", categoryId: null, note: "" };
}

/** A cash row that left the wallet into a "Between my pockets" category opens on Neither. */
export function formOf(row: TransactionRow, isTransfer: IsTransfer = () => false): ManualForm {
  const neither = row.amount < 0 && row.categoryId != null && isTransfer(row.categoryId);
  return {
    date: row.date,
    amount: shekelText(row.amount),
    direction: neither ? "neither" : row.amount > 0 ? "in" : "out",
    description: row.description,
    categoryId: row.categoryId,
    note: row.note ?? "",
  };
}

/** Neither needs a "Between my pockets" category: without one the row would count as spending. */
export function neitherNeedsCategory(form: ManualForm, isTransfer: IsTransfer): boolean {
  return form.direction === "neither" && !(form.categoryId != null && isTransfer(form.categoryId));
}

/** The input to send, or null while the form cannot be saved. */
export function inputOf(form: ManualForm, isTransfer: IsTransfer = () => false): ManualTransactionInput | null {
  const amount = parseShekels(form.amount);
  const description = form.description.trim();
  // A cash row moves some money: zero is not an amount here.
  if (amount === null || amount === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(form.date)) return null;
  if (description.length === 0 || description.length > DESCRIPTION_MAX || form.note.trim().length > NOTE_MAX) return null;
  if (neitherNeedsCategory(form, isTransfer)) return null;
  return {
    date: form.date,
    amount: form.direction === "in" ? amount : -amount,
    description,
    categoryId: form.categoryId,
    note: form.note.trim() || null,
  };
}
