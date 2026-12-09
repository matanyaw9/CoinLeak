import { describe, expect, it } from "vitest";
import { sameValue } from "./hover-tip";

describe("sameValue", () => {
  it("matches the same number or string", () => {
    expect(sameValue(3, 3)).toBe(true);
    expect(sameValue("food", "food")).toBe(true);
    expect(sameValue(3, 4)).toBe(false);
  });

  it("matches plain objects field by field", () => {
    expect(sameValue({ i: 2, key: "food" }, { i: 2, key: "food" })).toBe(true);
    expect(sameValue({ i: 2, key: null }, { i: 2, key: null })).toBe(true);
    expect(sameValue({ i: 2, key: "food" }, { i: 3, key: "food" })).toBe(false);
    expect(sameValue({ i: 2, key: "food" }, { i: 2 })).toBe(false);
    expect(sameValue({ i: 2 }, null)).toBe(false);
  });
});
