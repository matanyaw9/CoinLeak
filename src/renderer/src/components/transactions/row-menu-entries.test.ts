import { describe, expect, it, vi } from "vitest";
import type { Category, TransactionRow } from "@shared/types";
import { s } from "@/strings";
import { indexCategories } from "@/lib/categories";
import { rowMenu, type RowMenuActions } from "./row-menu-entries";

const groceries = { id: 2, parentId: null, name: "Groceries", kind: "expense", emoji: null, color: null, archived: false } as Category;
const index = indexCategories([groceries]);
const row = (id: number, more: Partial<TransactionRow> = {}) =>
  ({ id, description: " Shop ", amount: -1000, originalDate: null, categoryId: null, note: null, source: "sync", excluded: false, ...more }) as TransactionRow;

function actions(): RowMenuActions {
  return {
    makeRule: vi.fn(),
    addKnownPlace: vi.fn(),
    openNote: vi.fn(),
    editCash: vi.fn(),
    openDate: vi.fn(),
    resetDate: vi.fn(),
    setPaidWith: vi.fn(),
    setIgnored: vi.fn(),
    setGoneCounted: vi.fn(),
    trash: vi.fn(),
    choosePayment: vi.fn(),
    unmatch: vi.fn(),
    clearSelection: vi.fn(),
  };
}

const keys = (m: ReturnType<typeof rowMenu>) => m.entries.map((e) => e.key);
const entry = (m: ReturnType<typeof rowMenu>, key: string) => m.entries.find((e) => e.key === key);

describe("row menu entries", () => {
  it("one sorted synced row: rule, known place, note, paid with, ignore, trash", () => {
    const one = row(1, { categoryId: 2 });
    const act = actions();
    const menu = rowMenu(one, [one], index, act);
    expect(menu.heading).toBeUndefined();
    expect(keys(menu)).toEqual(["rule", "known", "note", "date", "paidWith", "ignore", "trash"]);
    entry(menu, "known")?.onSelect();
    expect(act.addKnownPlace).toHaveBeenCalledWith(" Shop ", groceries);
    entry(menu, "ignore")?.onSelect();
    expect(act.setIgnored).toHaveBeenCalledWith([one], true, undefined);
  });

  it("spec 65: a payment is chosen for what the user paid, and a match can be undone", () => {
    const shared = { group: "Flat", currency: "ILS", cost: 600, shareKnown: true };
    const open = (more: Partial<TransactionRow>) => {
      const one = row(1, more);
      const act = actions();
      return { one, act, menu: rowMenu(one, [one], index, act) };
    };
    const paid = open({ shared: { ...shared, kind: "expense", net: 400 } });
    entry(paid.menu, "payment")?.onSelect();
    expect(paid.act.choosePayment).toHaveBeenCalledWith(paid.one);
    expect(keys(open({ shared: { ...shared, kind: "payment", net: -400 } }).menu)[0]).toBe("payment");
    expect(keys(open({ shared: { ...shared, kind: "expense", net: -100 } }).menu)).not.toContain("payment");
    const matched = open({ match: { id: 5, group: "Flat", kind: "expense", description: "Dinner", date: "2026-02-01" } });
    entry(matched.menu, "unmatch")?.onSelect();
    expect(matched.act.unmatch).toHaveBeenCalledWith(matched.one);
  });

  it("a moved row goes back to its original date in one click", () => {
    const moved = row(1, { date: "2026-02-03", originalDate: "2026-01-30" });
    const act = actions();
    const menu = rowMenu(moved, [moved], index, act);
    expect(keys(menu)).toContain("date");
    entry(menu, "date-back")?.onSelect();
    expect(act.resetDate).toHaveBeenCalledWith(moved);
  });

  it("a cash row can be edited", () => {
    const cash = row(1, { source: "manual" });
    const act = actions();
    const menu = rowMenu(cash, [cash], index, act);
    expect(keys(menu)).toEqual(["rule", "note", "edit", "paidWith", "ignore", "trash"]);
    entry(menu, "edit")?.onSelect();
    expect(act.editCash).toHaveBeenCalledWith(cash);
  });

  it("a selection: a heading, no single-row entries, and the selection clears after", () => {
    const targets = [row(1, { categoryId: 2 }), row(2)];
    const act = actions();
    const menu = rowMenu(targets[0] as TransactionRow, targets, index, act);
    expect(menu.heading).toBe(s.rowMenu.forSelection(2));
    expect(keys(menu)).toEqual(["rule", "paidWith", "ignore", "trash"]);
    entry(menu, "ignore")?.onSelect();
    expect(act.setIgnored).toHaveBeenCalledWith(targets, true, act.clearSelection);
    entry(menu, "trash")?.onSelect();
    expect(act.trash).toHaveBeenCalledWith(targets, act.clearSelection);
  });

  it("rows that are all ignored offer to count them again", () => {
    const ignored = row(1, { excluded: true });
    const act = actions();
    const menu = rowMenu(ignored, [ignored], index, act);
    expect(entry(menu, "ignore")?.label).toBe(s.rowMenu.countAgain);
    entry(menu, "ignore")?.onSelect();
    expect(act.setIgnored).toHaveBeenCalledWith([ignored], false, undefined);
  });
});

// Spec 55: Paid with is a submenu of the list and Not set, on one row or a selection.
describe("paid with entry", () => {
  const submenu = (m: ReturnType<typeof rowMenu>) => entry(m, "paidWith")?.submenu ?? [];

  it("lists the seven ways and Not set, and a pick goes to the page", () => {
    const one = row(1);
    const act = actions();
    const items = submenu(rowMenu(one, [one], index, act));
    expect(items.map((e) => e.label)).toEqual([...Object.values(s.paidWith.label), s.paidWith.notSet]);
    items.find((e) => e.label === s.paidWith.label.bit)?.onSelect();
    expect(act.setPaidWith).toHaveBeenCalledWith([one], "bit", undefined);
    items.find((e) => e.label === s.paidWith.notSet)?.onSelect();
    expect(act.setPaidWith).toHaveBeenCalledWith([one], null, undefined);
  });

  it("ticks the current choice, and Not set when none is set", () => {
    const bit = row(1, { paidWith: "bit" });
    const ticked = (r: TransactionRow[]) => submenu(rowMenu(r[0] as TransactionRow, r, index, actions())).filter((e) => e.checked).map((e) => e.label);
    expect(ticked([bit])).toEqual([s.paidWith.label.bit]);
    expect(ticked([row(1)])).toEqual([s.paidWith.notSet]);
    expect(ticked([bit, row(2, { paidWith: "bit" })])).toEqual([s.paidWith.label.bit]);
    expect(ticked([bit, row(2, { paidWith: "cash" })])).toEqual([]);
  });

  it("on a selection acts on all of it and clears the selection after", () => {
    const targets = [row(1), row(2)];
    const act = actions();
    submenu(rowMenu(targets[0] as TransactionRow, targets, index, act)).find((e) => e.label === s.paidWith.label.cash)?.onSelect();
    expect(act.setPaidWith).toHaveBeenCalledWith(targets, "cash", act.clearSelection);
  });
});

// Spec 59: a row the bank dropped offers to count it, or to stop.
describe("dropped rows", () => {
  const uncounted = row(1, { dropped: true, status: "gone", flow: "gone" });
  const counted = row(2, { dropped: true, status: "pending", flow: "spending" });

  it("an uncounted one offers Count it anyway, first", () => {
    const act = actions();
    const menu = rowMenu(uncounted, [uncounted], index, act);
    expect(keys(menu)).toEqual(["dropped", "rule", "note", "date", "paidWith", "ignore", "trash"]);
    expect(entry(menu, "dropped")?.label).toBe(s.rowMenu.countAnyway(1));
    entry(menu, "dropped")?.onSelect();
    expect(act.setGoneCounted).toHaveBeenCalledWith([uncounted], true, undefined);
  });

  it("a counted one offers Don't count it", () => {
    const act = actions();
    const menu = rowMenu(counted, [counted], index, act);
    expect(entry(menu, "dropped")?.label).toBe(s.rowMenu.dontCount(1));
    entry(menu, "dropped")?.onSelect();
    expect(act.setGoneCounted).toHaveBeenCalledWith([counted], false, undefined);
  });

  it("a selection of dropped rows counts them all, then clears", () => {
    const act = actions();
    const menu = rowMenu(uncounted, [uncounted, counted], index, act);
    expect(entry(menu, "dropped")?.label).toBe(s.rowMenu.countAnyway(2));
    entry(menu, "dropped")?.onSelect();
    expect(act.setGoneCounted).toHaveBeenCalledWith([uncounted, counted], true, act.clearSelection);
  });

  it("is not offered when any row of the selection is not dropped", () => {
    const menu = rowMenu(uncounted, [uncounted, row(3)], index, actions());
    expect(entry(menu, "dropped")).toBeUndefined();
  });
});
