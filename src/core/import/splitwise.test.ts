import { describe, expect, it } from "vitest";
import { SPLITWISE_CSV, SPLITWISE_TRIP_CSV } from "../testing/splitwise";
import { readSplitwise } from "./splitwise";

const REFUSED = expect.objectContaining({ code: "FILE_NOT_SPLITWISE" }) as Error;

describe("readSplitwise (spec 65)", () => {
  const file = readSplitwise(SPLITWISE_CSV);
  const mine = file.expensesOf("Dana Test");

  it("lists the people and only the expenses that involve me", () => {
    expect(file.people).toEqual(["Dana Test", "Omer Sample", "Rona Example Demo"]);
    expect(mine).toHaveLength(8);
    expect(file.notInvolving("Dana Test")).toBe(1);
    expect(file.balanceOf("Dana Test")).toEqual(new Map([["ILS", 39_000]]));
  });

  it("reads what I paid minus my share, in agorot", () => {
    expect(mine[0]).toEqual({
      kind: "expense",
      date: "2026-01-03",
      description: "חשמל",
      category: "Electricity",
      cost: 60_000,
      currency: "ILS",
      net: 40_000,
      paid: 60_000, people: [{ name: "Omer Sample", net: -20_000 }, { name: "Rona Example Demo", net: -20_000 }],
    });
    expect(mine[1]).toMatchObject({ net: -10_000, paid: null });
    expect(mine[2]).toMatchObject({ description: 'סופר, ירקות "טרי"', cost: 9001, net: -3000 });
  });

  it("does not guess what I paid when two people paid", () => {
    expect(mine.find((e) => e.description === "Sofa")).toMatchObject({ net: 20_000, paid: null });
  });

  it("reads two currencies, and a settle-up without its text", () => {
    const trip = readSplitwise(SPLITWISE_TRIP_CSV);
    expect(trip.balanceOf("Dana Test")).toEqual(new Map([["CHF", 0], ["EUR", -4000]]));
    const expenses = trip.expensesOf("Dana Test");
    expect(expenses.map((e) => [e.kind, e.currency, e.net])).toEqual([
      ["expense", "CHF", 10_000],
      ["expense", "EUR", -4000],
      ["payment", "CHF", -10_000],
    ]);
    expect(expenses[2]).toMatchObject({ description: "", people: [{ name: "Omer Sample", net: 10_000 }] });
    expect(trip.exportedOn).toBe("2026-02-28");
  });

  it.each([
    ["another file", "Date,Amount\n2026-01-01,5\n"],
    ["nothing", ""],
    ["a missing column", SPLITWISE_CSV.replace("600.00,ILS,400.00,", "600.00,ILS,")],
    ["an amount that is not a number", SPLITWISE_CSV.replace("400.00", "4e2")],
    ["a date that is not one", SPLITWISE_CSV.replace("2026-01-03", "03/01/2026")],
    ["an expense that does not add up", SPLITWISE_CSV.replace("600.00,ILS,400.00", "600.00,ILS,390.00")],
    ["a total that does not match", SPLITWISE_CSV.replace("390.00,365.01", "391.00,364.01")],
    ["a cut off end", SPLITWISE_CSV.slice(0, SPLITWISE_CSV.indexOf("2026-01-31"))],
    ["two people with one name", SPLITWISE_CSV.replace("Omer Sample", "Dana Test")],
  ])("refuses %s whole", (_, text) => {
    expect(() => readSplitwise(text)).toThrow(REFUSED);
  });

  it("refuses a person who is not in the file", () => {
    expect(() => file.expensesOf("Someone")).toThrow(REFUSED);
  });
});
