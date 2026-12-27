// What the user types when importing a Splitwise group (spec 65): the group's
// name, guessed from the file's, and an exchange rate as text.

import type { SharedImportInput, SharedImportCounts, SharedFile, SharedGroup } from "@shared/types";

export const GROUP_NAME_MAX = 60;
/** Same limit as core: a bigger file is refused before it is read. */
export const FILE_MAX_BYTES = 5_000_000;

/** "flat_2026-12-26_export.csv" is the group "flat". */
export function groupNameOf(fileName: string): string {
  return fileName
    .replace(/\.csv$/i, "")
    .replace(/ ?\(\d+\)$/, "")
    .replace(/_\d{4}-\d{2}-\d{2}_export$/, "")
    .trim()
    .slice(0, GROUP_NAME_MAX);
}

/** "4.2" is 42000 ten-thousandths. Null when it is not a rate between 0.0001 and 1000. */
export function parseRate(text: string): number | null {
  const m = /^(\d{1,4})(?:[.,](\d{1,4}))?$/.exec(text.trim());
  if (!m) return null;
  const rate = Number(m[1]) * 10_000 + Number((m[2] ?? "").padEnd(4, "0"));
  return rate > 0 && rate <= 10_000_000 ? rate : null;
}

export function rateText(rate: number | null): string {
  return rate === null ? "" : String(rate / 10_000);
}

export interface SharedForm {
  me: string | null;
  group: string;
  startDate: string;
  categories: Record<string, number | null>;
  rates: Record<string, string>;
}

/** The form for a file just read: what was chosen last time for this group is filled in. */
export function startForm(file: SharedFile, fileName: string, groups: SharedGroup[]): SharedForm {
  // A group already here keeps its name, whatever this file is called.
  const group = file.known?.name ?? groupNameOf(fileName);
  const known = groups.find((g) => g.name === group);
  const others = groups.map((g) => g.me);
  const me = file.people.find((p) => p === (file.known?.me ?? known?.me)) ?? file.people.find((p) => others.includes(p)) ?? null;
  const rateOf = (currency: string) => known?.currencies.find((c) => c.currency === currency)?.rate ?? null;
  return {
    me,
    group,
    startDate: file.bankStart === null ? (known?.startDate ?? "") : "",
    categories: Object.fromEntries(file.categories.map((c) => [c.name, c.categoryId])),
    rates: Object.fromEntries(file.currencies.map((c) => [c.currency, rateText(rateOf(c.currency))])),
  };
}

/** What to send, or null while something is missing or wrong. An empty rate is fine: the user's own purchases give one, or its rows wait. */
export function inputOf(form: SharedForm, file: SharedFile, text: string): SharedImportInput | null {
  const group = form.group.trim();
  if (form.me === null || group === "") return null;
  if (file.bankStart === null && form.startDate === "") return null;
  if (Object.values(form.rates).some(isBadRate)) return null;
  return {
    text,
    me: form.me,
    group,
    startDate: file.bankStart === null ? form.startDate : null,
    categories: Object.entries(form.categories).map(([name, categoryId]) => ({ name, categoryId })),
    rates: Object.entries(form.rates).map(([currency, rate]) => ({ currency, rate: parseRate(rate) })),
  };
}

export const isBadRate = (text: string): boolean => text.trim() !== "" && parseRate(text) === null;

/** Core refuses these two. */
export const isRefused = (c: SharedImportCounts): boolean => c.alreadyIn !== null || c.older;

/** Nothing in the file is known here, and everything here would go: most likely another group's file. */
export const looksLikeOtherGroup = (c: SharedImportCounts): boolean => c.same === 0 && c.changed === 0 && c.removed > 0;
