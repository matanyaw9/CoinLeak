import { describe, expect, it } from "vitest";
import type { SharedFile, SharedGroup } from "@shared/types";
import { groupNameOf, inputOf, isBadRate, isRefused, looksLikeOtherGroup, parseRate, rateText, startForm } from "./shared-form";

const FILE: SharedFile = {
  known: null,
  people: ["Dana Test", "Omer Sample"],
  categories: [{ name: "Hotel", categoryId: 4 }, { name: "Taxi", categoryId: null }],
  currencies: [{ currency: "CHF", autoRate: null }],
  bankStart: "2026-01-01",
};
const GROUP: SharedGroup = {
  accountId: 9,
  name: "trip",
  me: "Dana Test",
  startDate: "2026-01-01",
  importedAt: "2026-02-01T00:00:00Z",
  rowCount: 3,
  adds: 0,
  comesOff: 0,
  currencies: [{ currency: "CHF", balance: 0, rate: 42_500, autoRate: null, waiting: 0 }],
};
const COUNTS = { added: 0, changed: 0, removed: 0, same: 0, beforeStart: 0, notInvolving: 0, waiting: 0, comesOff: 0, paidByMe: 0, adds: 0, paidByOthers: 0, splitwise: null, beforeHistory: 0, startDate: "2026-01-01", alreadyIn: null, older: false };

describe("the import form (spec 65)", () => {
  it("names the group after the file", () => {
    expect(groupNameOf("flat_2026-12-26_export.csv")).toBe("flat");
    expect(groupNameOf("flat_2026-12-26_export (1).csv")).toBe("flat");
    expect(groupNameOf("our-flat.CSV")).toBe("our-flat");
  });

  it("reads and writes a rate without a float", () => {
    expect(parseRate("4.2")).toBe(42_000);
    expect(parseRate("4,2")).toBe(42_000);
    expect(parseRate("0.0251")).toBe(251);
    for (const bad of ["", "0", "-1", "4.2.1", "abc", "1001", "4.23456"]) expect(parseRate(bad)).toBeNull();
    expect(rateText(42_000)).toBe("4.2");
    expect(isBadRate("")).toBe(false);
    expect(isBadRate("x")).toBe(true);
  });

  it("fills in what was chosen for the group before", () => {
    const form = startForm(FILE, "trip_2026-12-26_export.csv", [GROUP]);
    expect(form).toMatchObject({ me: "Dana Test", group: "trip", rates: { CHF: "4.25" }, categories: { Hotel: 4, Taxi: null } });
    // A new group: the same person, no rate.
    expect(startForm(FILE, "other.csv", [GROUP])).toMatchObject({ me: "Dana Test", rates: { CHF: "" } });
    expect(startForm(FILE, "other.csv", []).me).toBeNull();
  });

  it("knows a group again under another file name", () => {
    const known = { ...FILE, known: { name: "trip", me: "Dana Test" } };
    expect(startForm(known, "2_2027-01-26_export.csv", [GROUP])).toMatchObject({ me: "Dana Test", group: "trip", rates: { CHF: "4.25" } });
    expect(isRefused(COUNTS)).toBe(false);
    expect(isRefused({ ...COUNTS, alreadyIn: "trip" })).toBe(true);
    expect(isRefused({ ...COUNTS, older: true })).toBe(true);
  });

  it("waits until it knows who, which group and from when", () => {
    const form = startForm(FILE, "trip.csv", [GROUP]);
    expect(inputOf(form, FILE, "text")).toEqual({
      text: "text",
      me: "Dana Test",
      group: "trip",
      startDate: null,
      categories: [{ name: "Hotel", categoryId: 4 }, { name: "Taxi", categoryId: null }],
      rates: [{ currency: "CHF", rate: 42_500 }],
    });
    expect(inputOf({ ...form, me: null }, FILE, "")).toBeNull();
    expect(inputOf({ ...form, group: " " }, FILE, "")).toBeNull();
    expect(inputOf({ ...form, rates: { CHF: "x" } }, FILE, "")).toBeNull();
    expect(inputOf({ ...form, rates: { CHF: "" } }, FILE, "")?.rates).toEqual([{ currency: "CHF", rate: null }]);
    const noBank = { ...FILE, bankStart: null };
    // A group already here starts from its own day.
    expect(startForm(noBank, "trip.csv", [GROUP]).startDate).toBe("2026-01-01");
    expect(startForm(noBank, "other.csv", [GROUP]).startDate).toBe("");
    expect(inputOf(form, noBank, "")).toBeNull();
    expect(inputOf({ ...form, startDate: "2026-02-01" }, noBank, "")?.startDate).toBe("2026-02-01");
  });

  it("spots another group's file", () => {
    expect(looksLikeOtherGroup({ ...COUNTS, removed: 5, added: 9 })).toBe(true);
    expect(looksLikeOtherGroup({ ...COUNTS, removed: 5, same: 2 })).toBe(false);
    expect(looksLikeOtherGroup({ ...COUNTS, added: 9 })).toBe(false);
  });
});
