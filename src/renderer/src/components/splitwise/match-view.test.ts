import { describe, expect, it } from "vitest";
import type { SharedItem, SharedPayment } from "@shared/types";
import { currentItem, findItems, firstChoice, inGroup, inTab, itemSize, waiting, nextOpen, readTab, sorted, whoLine, whoWasIn, suggestionsIn } from "./match-view";

const payment = (id: number, more: Partial<SharedPayment> = {}): SharedPayment => ({
  id, accountId: 1, date: "2026-02-01", description: "SHOP", amount: -100, originalAmount: null, originalCurrency: null, shownOn: "2026-02-01", categoryId: null, categorySource: null, exact: true, matchedTo: null, ...more,
});
const item = (id: number, more: Partial<SharedItem> = {}): SharedItem => ({
  id, accountId: 9, group: "Flat", kind: "expense", date: "2026-02-01", description: "Lunch", category: "Dining out", people: [{ name: "Omer Sample", net: -50 }], currency: "ILS", money: -100, cost: 100, share: 50, owed: 50, historyFrom: null, moneyBack: false, backRule: false, alike: 0, categoryId: null, categorySource: null, categoryForAll: null, state: "open", payment: null, ...more,
});

describe("the Match Splitwise screen (spec 65)", () => {
  const suggestedPairs = (items: SharedItem[]) => suggestionsIn(items).map((x) => ({ id: x.item.id, bankId: x.payment.id }));

  it("offers only open suggestions, of the group shown", () => {
    const items = [item(1, { payment: payment(11) }), item(2), item(3, { state: "matched", payment: payment(13) }), item(4, { accountId: 8, payment: payment(14) })];
    expect(suggestedPairs(items)).toEqual([{ id: 1, bankId: 11 }, { id: 4, bankId: 14 }]);
    expect(suggestedPairs(inGroup(items, 9))).toEqual([{ id: 1, bankId: 11 }]);
  });

  it("what is older than the history does not wait", () => {
    const items = [item(1), item(2, { historyFrom: "2026-03-01" }), item(3, { state: "out" })];
    expect(waiting(items).map((i) => i.id)).toEqual([1]);
    expect(nextOpen(items, 0)).toBeNull();
  });

  it("goes on to the next line when the chosen one leaves", () => {
    const items = [item(1), item(2), item(3)];
    expect(currentItem(items, null)?.id).toBe(1);
    expect(currentItem(items, { id: 2, index: 1 })?.id).toBe(2);
    expect(currentItem([item(1), item(3)], { id: 2, index: 1 })?.id).toBe(3);
    expect(currentItem([item(1), item(2)], { id: 3, index: 2 })?.id).toBe(2);
    expect(currentItem([], { id: 3, index: 2 })).toBeUndefined();
  });

  it("ticks the suggestion or a free payment of the same amount, never one that is taken", () => {
    const taken = payment(1, { matchedTo: { id: 5, description: "Internet" } });
    expect(firstChoice(item(1), [taken, payment(2, { exact: false })])).toBeNull();
    expect(firstChoice(item(1), [taken, payment(2)])).toBe(2);
    expect(firstChoice(item(1, { payment: payment(3) }), [payment(2), payment(3)])).toBe(3);
    // A search that does not have the suggestion.
    expect(firstChoice(item(1, { payment: payment(3) }), [payment(4, { exact: false })])).toBeNull();
  });

  it("under All, goes on to the next line that waits", () => {
    const items = [item(1), item(2), item(3, { state: "matched" }), item(4)];
    expect(inTab(items, "all")).toHaveLength(4);
    expect(inTab(items, "matched").map((i) => i.id)).toEqual([3]);
    expect(nextOpen(items, 1)).toEqual({ id: 4, index: 3 });
    expect(nextOpen(items, 3)).toEqual({ id: 1, index: 0 });
    expect(nextOpen([item(1)], 0)).toBeNull();
  });

  it("finds by every word, in any detail, and sorts", () => {
    const items = [
      item(1),
      item(2, { description: "Hotel", date: "2026-03-05", money: -90_000, cost: 90_000, people: [{ name: "Rona Example", net: -1 }] }),
      item(3, { description: "Bus", date: "2026-01-05", money: null, cost: 5_000 }),
    ];
    const ids = (list: SharedItem[]) => list.map((i) => i.id);
    expect(ids(findItems(items, "  "))).toEqual([1, 2, 3]);
    expect(ids(findItems(items, "rona hot"))).toEqual([2]);
    expect(ids(findItems(items, "omer 50.00"))).toEqual([3]);
    expect(ids(findItems(items, "05-03-2026"))).toEqual([2]);
    expect(ids(findItems(items, "dining"))).toEqual([1, 2, 3]);
    expect(ids(sorted(items, "match", itemSize))).toEqual([1, 2, 3]);
    expect(ids(sorted(items, "newest", itemSize))).toEqual([2, 1, 3]);
    expect(ids(sorted(items, "oldest", itemSize))).toEqual([3, 1, 2]);
    expect(ids(sorted(items, "largest", itemSize))).toEqual([2, 3, 1]);
    expect(ids(sorted(items, "name", itemSize))).toEqual([3, 2, 1]);
  });

  it("says who paid and for whom", () => {
    expect(whoLine(item(1))).toBe("For you, Omer");
    expect(whoWasIn(item(1))).toEqual({ payers: [{ name: "You", amount: 100 }], receivers: [{ name: "You", amount: 50 }, { name: "Omer Sample", amount: 50 }], complete: true });
    const both = [{ name: "Omer Sample", net: 100 }, { name: "Rona Example", net: -200 }];
    expect(whoLine(item(1, { share: 0, people: both }))).toBe("Only for Rona · Paid with Omer");
    expect(whoWasIn(item(1, { share: 0, people: both })).payers[1]).toEqual({ name: "Omer Sample", amount: 100 });
    expect(whoLine(item(1, { share: null, money: null, people: both }))).toBe("For Rona · Paid with Omer");
    expect(whoWasIn(item(1, { share: null, money: null, people: both })).payers.map((p) => p.amount)).toEqual([null, null]);
    expect(whoLine(item(1, { kind: "payment", share: null, money: 100 }))).toBe("Omer paid you back");
    expect(whoLine(item(1, { kind: "payment", share: null, money: -100 }))).toBe("You paid Omer back");
    expect(whoLine(item(1, { people: [] }))).toBe("");
  });

  it("reads the tab from the address", () => {
    expect(readTab("matched")).toBe("matched");
    expect(readTab("x")).toBe("open");
  });
});
