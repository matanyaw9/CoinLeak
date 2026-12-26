// Who paid a Splitwise expense and who it was for (spec 65). The file only has
// what each person paid minus their share, so some amounts cannot be known.

import type { SharedPart, SharedPerson, SharedWho } from "@shared/types";

/** `net` is the user's own; `people` are the others. Null when the names were not kept (imported by an older version). */
export function whoOf(e: { cost: number; net: number; people: SharedPerson[] }): SharedWho | null {
  if (e.people.length === 0) return null;
  const all = [{ name: null, net: e.net }, ...e.people];
  const payers = all.filter((p) => p.net > 0);
  const owed = payers.reduce((sum, p) => sum + p.net, 0);
  // One payer paid it all. Several who are owed all of it have no share, so each paid what they are owed.
  const paidBy = (p: { net: number }): number | null => (payers.length === 1 ? e.cost : owed === e.cost ? p.net : null);
  const shareOf = (p: { net: number }): number | null => {
    if (p.net <= 0) return -p.net;
    const paid = paidBy(p);
    return paid === null ? null : Math.max(0, paid - p.net);
  };
  const parts = (from: typeof all, amount: (p: { net: number }) => number | null): SharedPart[] =>
    from.map((p) => ({ name: p.name, amount: amount(p) })).filter((p) => p.amount !== 0);
  return { paid: parts(payers, paidBy), shares: parts(all, shareOf) };
}
