import { describe, expect, it } from "vitest";
import { leftReason } from "./left-words";

describe("leftReason", () => {
  it("is fine when something is left", () => {
    expect(leftReason({ income: 1000, spending: 400, left: 600 })).toBe("fine");
  });

  it("is overspent only when spending beat income", () => {
    expect(leftReason({ income: 1000, spending: 1500, left: -500 })).toBe("overspent");
  });

  it("blames savings, not spending, when only savings moves took it below zero", () => {
    // Income 1,000, spent 600, moved 3,000 to savings: left -2,600.
    expect(leftReason({ income: 1000, spending: 600, left: -2600 })).toBe("savings");
  });
});
