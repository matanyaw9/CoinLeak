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
  Users,
  WalletCards,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import { PAID_WITH, type Category, type PaidWith, type SharedMatchInfo, type SharedSettleUp, type TransactionRow } from "@shared/types";
import { s } from "@/strings";
import type { CategoryIndex } from "@/lib/categories";
import { formatDateNumeric, formatDayShort, formatForeign } from "@/lib/format";
import { isCountedDropped, isGone } from "@/lib/review";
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
  /** Spec 65: whether CoinLeak has the payment of these Splitwise expenses. */
  setTracked(targets: TransactionRow[], tracked: boolean, after?: () => void): void;
  /** Spec 65: this bank line is that settle-up, or is not what it was matched to. */
  markPayback(row: TransactionRow, settleUp: SharedSettleUp): void;
  unmatch(match: SharedMatchInfo): void;
  clearSelection(): void;
}

/** The menu for `row`, acting on `targets`: the row alone, or the selection it is in. */
export function rowMenu(row: TransactionRow, targets: TransactionRow[], index: CategoryIndex, act: RowMenuActions, settleUps: SharedSettleUp[] = []): RowMenuModel {
  const many = targets.length > 1;
  const ignoredAll = allIgnored(targets);
  // A name typed on Splitwise is no shop (spec 65).
  const category = !many && !row.shared && row.categoryId != null ? index.byId.get(row.categoryId) : undefined;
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
  const shared = sharedEntry(targets, settleUps, act);
  if (shared) entries.unshift(shared);
  // First: it is what a right click on a dropped row is for.
  if (targets.every((t) => t.dropped)) entries.unshift(droppedEntry(targets, act));
  return { heading: many ? s.rowMenu.forSelection(targets.length) : undefined, entries };
}

/** Spec 65: whether CoinLeak has the payment of these Splitwise expenses, and which settle-up a bank line is. */
function sharedEntry(targets: TransactionRow[], settleUps: SharedSettleUp[], act: RowMenuActions): MenuEntry | undefined {
  const [row] = targets;
  if (row && targets.every((t) => t.shared?.tracked != null && !isGone(t))) {
    const on = !targets.every((t) => t.shared?.tracked);
    return {
      key: "tracked",
      label: on ? s.shared.track(targets.length) : s.shared.untrack(targets.length),
      hint: on ? s.shared.trackHint : s.shared.untrackHint,
      icon: on ? CircleCheck : CircleDashed,
      onSelect: () => act.setTracked(targets, on, targets.length > 1 ? act.clearSelection : undefined),
    };
  }
  if (!row || targets.length > 1) return undefined;
  const { match } = row;
  if (match) {
    const payback = match.kind === "payment";
    return {
      key: "unmatch",
      label: payback ? s.shared.notPayback : s.shared.unmatch,
      hint: s.shared.unmatchHint,
      icon: Link2Off,
      onSelect: () => act.unmatch(match),
    };
  }
  const choices = paybacksFor(row, settleUps);
  if (choices.length === 0) return undefined;
  return {
    key: "payback",
    label: s.shared.payback,
    hint: s.shared.paybackHint,
    icon: Users,
    onSelect: () => undefined,
    submenu: choices.map((c) => ({
      key: `payback-${c.id}`,
      label: s.shared.paybackChoice(formatForeign(Math.abs(c.money), c.currency), formatDayShort(c.date)),
      hint: c.group,
      icon: Users,
      onSelect: () => act.markPayback(row, c),
    })),
  };
}

const MOST_PAYBACKS = 6;

/** The settle-ups a bank line can be: money the same way, the same amount first, then the nearest day. */
export function paybacksFor(row: TransactionRow, settleUps: SharedSettleUp[]): SharedSettleUp[] {
  if (row.shared || row.flow === "internal" || row.flow === "excluded" || isGone(row)) return [];
  const other = (c: SharedSettleUp) => Number(c.currency !== "ILS" || c.money !== row.amount);
  const days = (c: SharedSettleUp) => Math.abs(Date.parse(c.date) - Date.parse(row.date));
  return settleUps
    .filter((c) => c.money * row.amount > 0)
    .sort((a, b) => other(a) - other(b) || days(a) - days(b))
    .slice(0, MOST_PAYBACKS);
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
