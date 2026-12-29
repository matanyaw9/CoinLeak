import { describe, expect, it } from "vitest";
import type { Account, ColumnMapping } from "@shared/types";
import { missing, setRole, startForm, startsOnPreview, targetOf, type TableRead } from "./mapping-form";

const mapping: ColumnMapping = { columns: ["date", "description", "out", "in"], outSign: "negative", dateOrder: "dmy" };
const account: Account = { id: 3, provider: "discount", kind: "bank", accountNumber: "1111", name: null, cardMode: null, lastSyncedAt: null };
const read: TableRead = { kind: "table", header: ["a", "b", "c", "d"], sample: [], guess: mapping, saved: null };

describe("setRole", () => {
  it("moves a role, and keeps one amount or the out and in pair", () => {
    expect(setRole(mapping, 1, "date").columns).toEqual(["skip", "date", "out", "in"]);
    expect(setRole(mapping, 2, "amount").columns).toEqual(["date", "description", "amount", "skip"]);
    expect(setRole(setRole(mapping, 2, "amount"), 3, "in").columns).toEqual(["date", "description", "skip", "in"]);
    expect(setRole(mapping, 0, "skip").columns).toEqual(["skip", "description", "out", "in"]);
  });
});

describe("the form", () => {
  it("asks for the account unless the layout is known", () => {
    const form = startForm(read, [account]);
    expect(form.account).toBeNull();
    expect(missing(form)).toEqual(["account"]);
    expect(startsOnPreview(read, form)).toBe(false);

    const known = { ...read, saved: { mapping, accountId: 3 } };
    expect(startsOnPreview(known, startForm(known, [account]))).toBe(true);
    // The account of the saved choice is gone: ask again.
    expect(startsOnPreview(known, startForm(known, []))).toBe(false);
  });

  it("a new account needs a name and four digits", () => {
    const form = startForm(read, []);
    expect(form.account).toBe("new");
    expect(targetOf({ ...form, fresh: { ...form.fresh, name: "Card", number: "12" } })).toBeNull();
    expect(targetOf({ ...form, fresh: { ...form.fresh, name: " Card ", number: " 4321 " } })).toEqual({
      name: "Card",
      kind: "bank",
      provider: "other",
      number: "4321",
    });
    expect(missing({ ...form, mapping: { ...mapping, columns: ["skip", "skip", "skip", "skip"] } })).toEqual([
      "date",
      "description",
      "amount",
      "account",
    ]);
  });
});
