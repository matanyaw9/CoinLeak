// "Always put X in Y?" (spec 09 item 4, spec 13): the gentle offer after the
// user sorts a row by hand. Yes adds the shop to the category's known places;
// the other button opens the rule editor instead. Spec 48 B (F107): the
// toast first asks the preview how many other rows the rule would sort.

import { toast } from "sonner";
import type { Category, RulePreview } from "@shared/types";
import { call } from "@/lib/api";
import { suggestFor, type SortedRow } from "@/lib/review-rows";
import { s } from "@/strings";

// The offer's X sits inside the top right corner, not on sonner's outer edge.
const CLOSE =
  "!left-auto !right-2 !top-2 !size-6 !transform-none !border-0 !bg-transparent !text-muted-foreground hover:!bg-accent hover:!text-foreground [&>svg]:!size-3.5";

/**
 * The other rows the rule would change, from its preview: matching rows
 * except the one just sorted, those already in the category, those a higher
 * rule decides and the rule's exceptions. The preview lists at most 500; past
 * that the count is scaled from the listed rows and `about` is true.
 */
export function otherRows(preview: RulePreview, rowId: number): { others: number; uncategorized: number; about: boolean } {
  const skip = new Set([...preview.alreadyHere, ...preview.higherRule, ...preview.exceptions]);
  const listed = preview.sample.filter((r) => r.id !== rowId);
  const changing = listed.filter((r) => !skip.has(r.id));
  const uncategorized = changing.filter((r) => r.categoryId === null).length;
  if (preview.more === 0) return { others: changing.length, uncategorized, about: false };
  // Past the listed rows: all matches, less the one just sorted and the listed ones that would not change.
  const others = Math.max(0, preview.matches - 1 - (listed.length - changing.length));
  const share = changing.length > 0 ? uncategorized / changing.length : 0;
  return { others, uncategorized: Math.round(share * others), about: true };
}

/** The toast's body: the usual line, and what else the rule would sort when it would sort others. */
export function offerBody(preview: RulePreview | null, rowId: number): string {
  if (!preview) return s.rules.offerBody;
  const { others, uncategorized, about } = otherRows(preview, rowId);
  return others > 0 ? `${s.rules.offerBody} ${s.rules.offerAlso(others, uncategorized, about)}` : s.rules.offerBody;
}

/** The rule the offer would make and its preview, or null when it cannot be had. */
async function draftOffer(row: SortedRow, category: Category): Promise<{ name: string; preview: RulePreview } | null> {
  try {
    const draft = await suggestFor([row.id], category);
    // Names on Splitwise repeat with other amounts: by the name alone (spec 65).
    const rule = row.shared ? { ...draft, conditions: draft.conditions.filter((c) => c.kind === "text") } : draft;
    return { name: draft.name, preview: await call("rules:preview", rule) };
  } catch {
    return null;
  }
}

/** `still` keeps it up without transitions, for screenshot runs. */
export async function offerRule(
  row: SortedRow,
  category: Category,
  answers: { addKnownPlace(): void; makeRule(): void },
  still = false,
): Promise<void> {
  const draft = await draftOffer(row, category);
  // Typed by hand on Splitwise, so by its main word, and the editor shows what that catches before it is saved.
  const what = row.shared ? s.rules.offerWord(draft?.name ?? row.description.trim()) : row.description.trim();
  toast(`${s.rules.offerLead}${what}${s.rules.offerInto}${category.name}${s.rules.offerEnd}`, {
    description: offerBody(draft?.preview ?? null, row.id),
    duration: still ? Infinity : 8000,
    // spec 17: an X to close it; it still goes away by itself.
    closeButton: true,
    classNames: { closeButton: CLOSE },
    // Hidden screenshot runs never advance transitions; demo shots skip them.
    className: still ? "!transition-none" : undefined,
    ...(row.shared
      ? { action: { label: s.rulesV2.knownPlaces.offerRule, onClick: answers.makeRule } }
      : {
          action: { label: s.rulesV2.knownPlaces.offerYes, onClick: answers.addKnownPlace },
          cancel: { label: s.rulesV2.knownPlaces.offerRule, onClick: answers.makeRule },
        }),
  });
}
