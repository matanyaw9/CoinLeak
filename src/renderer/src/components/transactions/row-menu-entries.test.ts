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
    setTracked: vi.fn(),
    markPayback: vi.fn(),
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

  describe("spec 65: Splitwise", () => {
    const paid = (id: number, tracked: boolean | null) =>
      row(id, { flow: "refund", shared: { group: "Flat", kind: "expense", currency: "ILS", cost: 600, net: 400, paid: 600, share: 200, tracked, beforeHistory: false, who: null } });

    it("the payment was tracked or not, for one row or several", () => {
      const act = actions();
      const [a, b] = [paid(1, true), paid(2, false)];
      entry(rowMenu(a, [a], index, act), "tracked")?.onSelect();
      expect(act.setTracked).toHaveBeenLastCalledWith([a], false, undefined);
      entry(rowMenu(a, [a, b], index, act), "tracked")?.onSelect();
      expect(act.setTracked).toHaveBeenLastCalledWith([a, b], true, act.clearSelection);
      // Not for what someone else paid, nor with a bank row among them.
      const [theirs, shop] = [paid(3, null), row(4)];
      expect(keys(rowMenu(theirs, [theirs], index, act))).not.toContain("tracked");
      expect(keys(rowMenu(a, [a, shop], index, act))).not.toContain("tracked");
    });

    it("a bank line is one of the settle-ups that went the same way, the likeliest first", () => {
      const act = actions();
      const line = row(1, { amount: 30_000, flow: "income", date: "2026-02-20" });
      const settle = (id: number, date: string, money: number, currency = "ILS") => ({ id, group: "Flat", date, money, currency });
      const list = [settle(5, "2026-02-19", 10_000), settle(6, "2026-01-01", 30_000), settle(7, "2026-02-20", -30_000), settle(8, "2026-02-10", 30_000, "EUR")];
      const menu = rowMenu(line, [line], index, act, list);
      expect(entry(menu, "payback")?.submenu?.map((e) => e.key)).toEqual(["payback-6", "payback-5", "payback-8"]);
      entry(menu, "payback")?.submenu?.[0]?.onSelect();
      expect(act.markPayback).toHaveBeenCalledWith(line, list[1]);
      expect(keys(rowMenu(line, [line], index, act))).not.toContain("payback");
      const bill = { ...line, flow: "internal" as const };
      expect(keys(rowMenu(bill, [bill], index, act, list))).not.toContain("payback");
    });

    it("a match can be undone", () => {
      const act = actions();
      const match = { id: 5, group: "Flat", kind: "payment" as const, description: "Settle-up", date: "2026-02-01" };
      const line = row(1, { match, flow: "internal" });
      entry(rowMenu(line, [line], index, act), "unmatch")?.onSelect();
      expect(act.unmatch).toHaveBeenCalledWith(match);
    });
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
