import { describe, expect, it } from "vitest";
import { whoOf } from "./shared-who";

const [OMER, RONA] = ["Omer Sample", "Rona Example"];

describe("who paid and for whom (spec 65)", () => {
  it("knows every part when one person paid", () => {
    expect(whoOf({ cost: 9_000, net: -3_000, people: [{ name: OMER, net: 6_000 }, { name: RONA, net: -3_000 }] })).toEqual({
      paid: [{ name: OMER, amount: 9_000 }],
      shares: [{ name: null, amount: 3_000 }, { name: OMER, amount: 3_000 }, { name: RONA, amount: 3_000 }],
    });
    // Omer paid something that was only for me.
    expect(whoOf({ cost: 3_800, net: -3_800, people: [{ name: OMER, net: 3_800 }] })).toEqual({
      paid: [{ name: OMER, amount: 3_800 }],
      shares: [{ name: null, amount: 3_800 }],
    });
  });

  it("knows what each of several paid when none of it was for them", () => {
    expect(whoOf({ cost: 20_000, net: 10_000, people: [{ name: OMER, net: 10_000 }, { name: RONA, net: -20_000 }] })).toEqual({
      paid: [{ name: null, amount: 10_000 }, { name: OMER, amount: 10_000 }],
      shares: [{ name: RONA, amount: 20_000 }],
    });
  });

  it("does not guess when several paid and shared it too", () => {
    expect(whoOf({ cost: 90_000, net: 20_000, people: [{ name: OMER, net: 10_000 }, { name: RONA, net: -30_000 }] })).toEqual({
      paid: [{ name: null, amount: null }, { name: OMER, amount: null }],
      shares: [{ name: null, amount: null }, { name: OMER, amount: null }, { name: RONA, amount: 30_000 }],
    });
  });

  it("says nothing with no names", () => {
    expect(whoOf({ cost: 100, net: -50, people: [] })).toBeNull();
  });
});
