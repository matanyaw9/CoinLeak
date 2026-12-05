// What the row menu (spec 11) offers for a row: make a rule, add the shop to
// its category's known places (spec 13), a note and editing a cash row (spec
// 20), paid back for a purchase (spec 33), paid with (spec 55), ignore or count again, and
// trash. On a row that is part of the selection, the menu acts on the whole
// selection. Entries that need a dialog ask the page to open it.

import {
  Banknote,
  CircleEllipsis,
  CreditCard,
  Eye,
  EyeOff,
  HandCoins,
  Landmark,
  ListPlus,
  Package,
  Pencil,
  Repeat,
  Smartphone,
  StickyNote,
  Trash2,
  Unlink,
  CircleOff,
  WalletCards,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import { PAID_WITH, type Category, type PaidWith, type TransactionRow } from "@shared/types";
import { s } from "@/strings";
import type { CategoryIndex } from "@/lib/categories";
import { allIgnored } from "@/lib/review-rows";
import type { MenuEntry, RowMenuModel } from "./row-menu";

/** What the entries do; the page wires them to its dialogs and calls. */
export interface RowMenuActions {
  makeRule(targets: TransactionRow[]): void;
  addKnownPlace(description: string, category: Category): void;
  openNote(id: number): void;
  editCash(row: TransactionRow): void;
  /** Spec 33: the Paid back dialog, or Not paid back for a row already linked. */
  openPaidBack(row: TransactionRow): void;
  /** Spec 55: how it was paid; null is Not set. */
  setPaidWith(targets: TransactionRow[], paidWith: PaidWith | null, after?: () => void): void;
  setIgnored(targets: TransactionRow[], excluded: boolean, after?: () => void): void;
  trash(targets: TransactionRow[], after: () => void): void;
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
    const paidBack = paidBackEntry(row, act);
    if (paidBack) entries.push(paidBack);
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
  return { heading: many ? s.rowMenu.forSelection(targets.length) : undefined, entries };
}

/** Spec 33: money in that can be marked as paying back a purchase. Not card bills, gone or trashed rows. */
export function canPayBack(row: TransactionRow): boolean {
  return !row.paidBackFor && row.amount > 0 && row.flow !== "internal" && row.flow !== "trashed" && row.status !== "gone";
}

/** Spec 33: money in can pay back a purchase; once linked, the menu offers to undo it instead. */
function paidBackEntry(row: TransactionRow, act: RowMenuActions): MenuEntry | null {
  const open = () => act.openPaidBack(row);
  if (row.paidBackFor) return { key: "notPaidBack", label: s.paidBack.clear, hint: s.paidBack.clearHint, icon: Unlink, onSelect: open };
  if (!canPayBack(row)) return null;
  return { key: "paidBack", label: s.paidBack.menu, hint: s.paidBack.menuHint, icon: HandCoins, onSelect: open };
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
