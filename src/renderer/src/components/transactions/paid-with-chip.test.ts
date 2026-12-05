// Spec 55: when a row shows its "paid with" chip.

import { describe, expect, it } from "vitest";
import type { TransactionRow } from "@shared/types";
import { showsPaidWith } from "./transaction-row";

const row = (more: Partial<TransactionRow>) => ({ id: 1, source: "sync", paidWith: null, ...more }) as TransactionRow;

describe("the paid with chip", () => {
  it("shows for Bit, PayBox and the other ways, guessed or chosen", () => {
    expect(showsPaidWith(row({ paidWith: "bit", paidWithSource: "auto" }))).toBe(true);
    expect(showsPaidWith(row({ paidWith: "paybox", paidWithSource: "auto" }))).toBe(true);
    expect(showsPaidWith(row({ paidWith: "standing_order", paidWithSource: "user" }))).toBe(true);
  });

  it("is absent when not set", () => {
    expect(showsPaidWith(row({}))).toBe(false);
    expect(showsPaidWith(row({ paidWith: undefined }))).toBe(false);
  });

  it("does not say Cash again on a cash-wallet row, but does on a bank row paid in cash", () => {
    expect(showsPaidWith(row({ paidWith: "cash", source: "manual" }))).toBe(false);
    expect(showsPaidWith(row({ paidWith: "cash", source: "sync" }))).toBe(true);
    expect(showsPaidWith(row({ paidWith: "bit", source: "manual" }))).toBe(true);
  });
});
