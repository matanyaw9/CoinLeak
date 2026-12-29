// What the import screen has chosen so far (spec 72): one role per column, and
// whose account the file is. Pure, so it is easy to test.

import type { Account, AccountKind, BankFileRead, ColumnMapping, ColumnRole, FileProvider, ImportTarget } from "@shared/types";

export type TableRead = Extract<BankFileRead, { kind: "table" }>;

export const ROLES: readonly ColumnRole[] = ["date", "description", "amount", "out", "in", "charged", "skip"];

export interface NewAccount {
  name: string;
  kind: AccountKind;
  provider: FileProvider;
  number: string;
}

export interface ImportForm {
  mapping: ColumnMapping;
  /** An account id, "new", or null while nothing is chosen. */
  account: number | "new" | null;
  fresh: NewAccount;
}

const EMPTY: NewAccount = { name: "", kind: "bank", provider: "other", number: "" };

/** A saved choice for this layout, else the guess. With no account yet, a new one is the only answer. */
export function startForm(read: TableRead, accounts: readonly Account[]): ImportForm {
  const saved = read.saved && accounts.some((a) => a.id === read.saved?.accountId) ? read.saved : null;
  return {
    mapping: read.saved?.mapping ?? read.guess,
    account: saved ? saved.accountId : accounts.length === 0 ? "new" : null,
    fresh: EMPTY,
  };
}

/** A file whose layout and account are known goes straight to the preview. */
export const startsOnPreview = (read: TableRead, form: ImportForm): boolean =>
  read.saved !== null && typeof form.account === "number" && missing(form).length === 0;

/** A role is in one column, and the file has one amount column or money out and in, never both. */
export function setRole(mapping: ColumnMapping, column: number, role: ColumnRole): ColumnMapping {
  const takes: ColumnRole[] = role === "skip" ? [] : [role];
  if (role === "amount") takes.push("out", "in");
  if (role === "out" || role === "in") takes.push("amount");
  const columns = mapping.columns.map((was, i) => (i === column ? role : takes.includes(was) ? "skip" : was));
  return { ...mapping, columns };
}

export type Missing = "date" | "description" | "amount" | "account";

export function missing(form: ImportForm): Missing[] {
  const has = (role: ColumnRole) => form.mapping.columns.includes(role);
  const out: Missing[] = [];
  if (!has("date")) out.push("date");
  if (!has("description")) out.push("description");
  if (!has("amount") && !has("out") && !has("in")) out.push("amount");
  if (targetOf(form) === null) out.push("account");
  return out;
}

export function targetOf({ account, fresh }: ImportForm): ImportTarget | null {
  if (typeof account === "number") return { accountId: account };
  if (account === null) return null;
  const name = fresh.name.trim();
  const number = fresh.number.trim();
  return name !== "" && number.replace(/\D/g, "").length >= 4 ? { ...fresh, name, number } : null;
}
