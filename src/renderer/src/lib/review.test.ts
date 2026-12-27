// Review actions: each answer calls the right channel with the right
// arguments, and Undo sends back what the row was before.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TransactionRow } from "@shared/types";
import { answerCardBill, cardBillActions, cardBillWhy, deleteGone, isGone, markCardBill, setGoneCounted, switchCardMode } from "./review";

const row = (patch: Partial<TransactionRow>): TransactionRow => ({
  id: 7,
  accountId: 1,
  date: "2026-11-04",
  processedDate: "2026-11-04",
  amount: -128460, counted: -128460,
  originalAmount: null,
  originalCurrency: null,
  description: "card bill",
  memo: null,
  status: "completed",
  originalDate: null,
  dropped: false,
  installment: null,
  categoryId: null,
  categorySource: null,
  note: null,
  excluded: false,
  flow: "spending",
  flags: [],
  ruleId: null,
  ...patch,
});

const flagged = row({ flags: ["uncategorized", "possible_card_bill"] });
const internal = row({ id: 8, flow: "internal" });

let invoke: ReturnType<typeof vi.fn>;
beforeEach(() => {
  invoke = vi.fn().mockResolvedValue({ ok: true, value: { updated: 1, deleted: 1 } });
  vi.stubGlobal("window", { coinleak: { invoke, on: vi.fn() } });
});
afterEach(() => vi.unstubAllGlobals());

describe("card bill answers", () => {
  it("offers 'tracked' and 'spending' on a possible card bill", () => {
    expect(cardBillActions(flagged).map((a) => a.internal)).toEqual([true, false]);
  });

  it("offers 'count it' and 'let CoinLeak decide' on an internal row", () => {
    expect(cardBillActions(internal).map((a) => a.internal)).toEqual([false, null]);
  });

  it("offers nothing on an ordinary row", () => {
    expect(cardBillActions(row({}))).toEqual([]);
  });

  it.each([true, false, null])("sends setInternal %s, and Undo sends back what the app said was there", async (answer) => {
    const before = [{ id: 8, internal: true, internalByUser: false }];
    invoke.mockResolvedValueOnce({ ok: true, value: { updated: 1, before } });
    const undo = await answerCardBill(internal, answer);
    expect(invoke).toHaveBeenLastCalledWith("transactions:setInternal", { ids: [8], internal: answer });
    await undo();
    expect(invoke).toHaveBeenLastCalledWith("transactions:restoreInternal", { states: before });
  });

  it("throws the fixed error and offers no Undo when the app refuses", async () => {
    invoke.mockResolvedValueOnce({ ok: false, error: { code: "DATABASE", message: "Could not read or write your data file." } });
    await expect(answerCardBill(flagged, true)).rejects.toMatchObject({ code: "DATABASE" });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});

describe("gone rows and card mode", () => {
  it("recognizes a gone row by status or flow", () => {
    expect(isGone(row({ status: "gone" }))).toBe(true);
    expect(isGone(row({ flow: "gone" }))).toBe(true);
    expect(isGone(row({ status: "pending" }))).toBe(false);
  });

  it("deletes gone rows through deleteGone", async () => {
    await deleteGone([9]);
    expect(invoke).toHaveBeenCalledWith("transactions:deleteGone", { ids: [9] });
  });

  it("counts only the dropped rows that are not counted yet, and Undo stops counting just those", async () => {
    const uncounted = row({ id: 9, dropped: true, status: "gone", flow: "gone" });
    const counted = row({ id: 10, dropped: true, status: "pending" });
    const { undo } = await setGoneCounted([uncounted, counted], true);
    expect(invoke).toHaveBeenLastCalledWith("transactions:update", { ids: [9], patch: { goneCounted: true } });
    await undo();
    expect(invoke).toHaveBeenLastCalledWith("transactions:update", { ids: [9], patch: { goneCounted: false } });
    await setGoneCounted([uncounted, counted], false);
    expect(invoke).toHaveBeenLastCalledWith("transactions:update", { ids: [10], patch: { goneCounted: false } });
  });

  it("switches card mode, and Undo switches it back", async () => {
    const undo = await switchCardMode(2, "credit", "debit");
    expect(invoke).toHaveBeenLastCalledWith("accounts:setCardMode", { accountId: 2, mode: "debit" });
    await undo();
    expect(invoke).toHaveBeenLastCalledWith("accounts:setCardMode", { accountId: 2, mode: "credit" });
  });
});

describe("card bills that did not pair (spec 61)", () => {
  const cardName = (id: number) => (id === 3 ? "Cal ··1234" : undefined);

  it("says each reason in plain words", () => {
    const why = (reason: Parameters<typeof cardBillWhy>[0]) => cardBillWhy(reason, cardName);
    expect(why({ code: "same_amount_far", accountId: 3, days: 5 })).toBe("A Cal ··1234 charge of the same amount is 5 days away.");
    expect(why({ code: "same_amount_far", accountId: 3, days: 1 })).toBe("A Cal ··1234 charge of the same amount is 1 day away.");
    expect(why({ code: "same_amount_taken", accountId: 3 })).toBe("The Cal ··1234 charge of the same amount already pays another bank line.");
    expect(why({ code: "bill_day_differs", accountId: 3, gap: 123450 })).toBe("The Cal ··1234 bill around then differs by ₪1,234.50.");
    expect(why({ code: "no_purchase" })).toBe("No synced card has a charge like this. If it pays a card you do not sync, it is spending.");
    expect(why({ code: "no_card" })).toBe("No synced card fits this line. If it pays a card you do not sync, it is spending.");
  });

  it("falls back to the plain line without a reason or a known card", () => {
    expect(cardBillWhy(undefined, cardName)).toBe("It counts as spending for now.");
    expect(cardBillWhy({ code: "same_amount_taken", accountId: 9 }, cardName)).toBe("It counts as spending for now.");
  });

  it("marks the line with a card, and Undo puts it back", async () => {
    const before = [{ id: 7 }];
    invoke.mockResolvedValueOnce({ ok: true, value: { updated: 1, before } });
    const undo = await markCardBill(flagged, 3);
    expect(invoke).toHaveBeenLastCalledWith("transactions:setCardBill", { id: 7, accountId: 3 });
    await undo();
    expect(invoke).toHaveBeenLastCalledWith("transactions:restoreInternal", { states: before });
  });
});
