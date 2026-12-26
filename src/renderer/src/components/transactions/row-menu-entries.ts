// What the row menu (spec 11) offers for a row: make a rule, add the shop to
// its category's known places (spec 13), a note and editing a cash row (spec
// 20), paid with (spec 55), ignore or count again, count a dropped row anyway (spec 59), and
// trash. On a row that is part of the selection, the menu acts on the whole
// selection. Entries that need a dialog ask the page to open it.

import {
  Banknote,
  CalendarDays,
  CircleCheck,
  CircleDashed,
  CircleEllipsis,
  CreditCard,
  Eye,
  EyeOff,
  Landmark,
  Link2,
  Link2Off,
  ListPlus,
  Package,
  Pencil,
  Repeat,
  Smartphone,
  StickyNote,
  Trash2,
  CircleOff,
  Undo2,
  WalletCards,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import { PAID_WITH, type Category, type PaidWith, type TransactionRow } from "@shared/types";
import { s } from "@/strings";
import type { CategoryIndex } from "@/lib/categories";
import { formatDateNumeric } from "@/lib/format";
import { isCountedDropped } from "@/lib/review";
import { allIgnored } from "@/lib/review-rows";
import type { MenuEntry, RowMenuModel } from "./row-menu";

/** What the entries do; the page wires them to its dialogs and calls. */
export interface RowMenuActions {
  makeRule(targets: TransactionRow[]): void;
  addKnownPlace(description: string, category: Category): void;
  openNote(id: number): void;
  editCash(row: TransactionRow): void;
  /** Spec 66: a synced row on another day. */
  openDate(row: TransactionRow): void;
  /** Spec 66: back on its original date. */
  resetDate(row: TransactionRow): void;
  /** Spec 55: how it was paid; null is Not set. */
  setPaidWith(targets: TransactionRow[], paidWith: PaidWith | null, after?: () => void): void;
  setIgnored(targets: TransactionRow[], excluded: boolean, after?: () => void): void;
  /** Spec 59: rows the bank dropped, counted anyway or not. */
  setGoneCounted(targets: TransactionRow[], counted: boolean, after?: () => void): void;
  trash(targets: TransactionRow[], after: () => void): void;
  /** Spec 65: opens Match Splitwise for a row with no payment, or undoes a match. */
  choosePayment(row: TransactionRow): void;
  unmatch(row: TransactionRow): void;
  clearSelection(): void;
}

/** The menu for `row`, acting on `targets`: the row alone, or the selection it is in. */
export function rowMenu(row: TransactionRow, targets: TransactionRow[], index: CategoryIndex, act: RowMenuActions): RowMenuModel {
  const many = targets.length > 1;
  const ignoredAll = allIgnored(targets);
  const category = !many && row.categoryId != null ? index.byId.get(row.categoryId) : undefined;
  const entries: MenuEntry[] = [
    {
      key: "rule",
      label: many ? s.rowMenu.makeRuleMany(targets.length) : s.rowMenu.makeRule(row.description.trim()),
      icon: WandSparkles,
      onSelect: () => act.makeRule(targets),
    },
  ];
  if (category) {
    entries.push({
      key: "known",
      label: s.rulesV2.knownPlaces.add(row.description.trim(), category.name),
      hint: s.rulesV2.knownPlaces.addHint,
      icon: ListPlus,
      onSelect: () => act.addKnownPlace(row.description, category),
    });
  }
  if (!many) {
    entries.push({ key: "note", label: row.note ? s.note.edit : s.note.add, icon: StickyNote, onSelect: () => act.openNote(row.id) });
    if (row.source === "manual") entries.push({ key: "edit", label: s.cash.edit, icon: Pencil, onSelect: () => act.editCash(row) });
    else entries.push({ key: "date", label: s.moveDate.menu, hint: s.moveDate.menuHint, icon: CalendarDays, onSelect: () => act.openDate(row) });
    if (row.originalDate !== null) {
      entries.push({ key: "date-back", label: s.moveDate.back(formatDateNumeric(row.originalDate)), hint: s.moveDate.backHint, icon: Undo2, onSelect: () => act.resetDate(row) });
    }
  }
  entries.push(paidWithEntry(targets, act));
  entries.push(
    {
      key: "ignore",
      label: ignoredAll ? s.rowMenu.countAgain : s.rowMenu.ignore,
      hint: ignoredAll ? undefined : s.rowMenu.ignoreHint,
      icon: ignoredAll ? Eye : EyeOff,
      // A single row keeps whatever is selected elsewhere; a selection is done with.
      onSelect: () => act.setIgnored(targets, !ignoredAll, many ? act.clearSelection : undefined),
    },
    {
      key: "trash",
      label: s.rowMenu.trash,
      hint: s.rowMenu.trashHint,
      icon: Trash2,
      danger: true,
      onSelect: () => act.trash(targets, act.clearSelection),
    },
  );
  const shared = many ? undefined : sharedEntry(row, act);
  if (shared) entries.unshift(shared);
  // First: it is what a right click on a dropped row is for.
  if (targets.every((t) => t.dropped)) entries.unshift(droppedEntry(targets, act));
  return { heading: many ? s.rowMenu.forSelection(targets.length) : undefined, entries };
}

/** Spec 65: a matched payment can be let go; a Splitwise row marked as not in CoinLeak can still get its payment. */
function sharedEntry(row: TransactionRow, act: RowMenuActions): MenuEntry | undefined {
  if (row.match) {
    return { key: "unmatch", label: s.shared.unmatch, hint: s.shared.unmatchHint, icon: Link2Off, onSelect: () => act.unmatch(row) };
  }
  if (!row.shared || row.dropped || (row.shared.kind === "expense" && row.shared.net <= 0)) return undefined;
  return { key: "payment", label: s.shared.findPayment, hint: s.shared.findPaymentHint, icon: Link2, onSelect: () => act.choosePayment(row) };
}

/** Spec 59: "Count it anyway", or "Don't count it" when every target already counts. */
function droppedEntry(targets: TransactionRow[], act: RowMenuActions): MenuEntry {
  const count = !targets.every(isCountedDropped);
  const n = targets.length;
  return {
    key: "dropped",
    label: count ? s.rowMenu.countAnyway(n) : s.rowMenu.dontCount(n),
    hint: count ? s.rowMenu.countAnywayHint : s.rowMenu.dontCountHint,
    icon: count ? CircleCheck : CircleDashed,
    onSelect: () => act.setGoneCounted(targets, count, n > 1 ? act.clearSelection : undefined),
  };
}

/** Spec 55: each way to pay has its own small icon, in the chip, the menus and the filter. */
export const PAID_WITH_ICON: Record<PaidWith, LucideIcon> = {
  cash: Banknote,
  bit: Smartphone,
  paybox: Package,
  card: CreditCard,
  transfer: Landmark,
  standing_order: Repeat,
  other: CircleEllipsis,
};

/** What `targets` share: the one way they were all paid, or undefined when they differ or none is set. */
export function sharedPaidWith(targets: TransactionRow[]): PaidWith | undefined {
  const first = targets[0]?.paidWith ?? undefined;
  return first !== undefined && targets.every((t) => t.paidWith === first) ? first : undefined;
}

/** Spec 55: Paid with, a submenu of the list and Not set. The current choice has a tick. */
function paidWithEntry(targets: TransactionRow[], act: RowMenuActions): MenuEntry {
  const current = sharedPaidWith(targets);
  const clear = () => act.setPaidWith(targets, null, targets.length > 1 ? act.clearSelection : undefined);
  const choices: MenuEntry[] = PAID_WITH.map((id) => ({
    key: `paidWith-${id}`,
    label: s.paidWith.label[id],
    icon: PAID_WITH_ICON[id],
    checked: current === id,
    onSelect: () => act.setPaidWith(targets, id, targets.length > 1 ? act.clearSelection : undefined),
  }));
  choices.push({ key: "paidWith-none", label: s.paidWith.notSet, icon: CircleOff, checked: targets.every((t) => !t.paidWith), onSelect: clear });
  return { key: "paidWith", label: s.paidWith.menu, hint: s.paidWith.menuHint, icon: WalletCards, onSelect: () => undefined, submenu: choices };
}
