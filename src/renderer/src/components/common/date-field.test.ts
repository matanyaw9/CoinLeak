import { describe, expect, it } from "vitest";
import { dateText, parseTypedDate, stepDate } from "./date-field";

describe("DateField pure parts", () => {
  it.each(["5-12-2026", "05/12/2026", "5.12.2026", " 05-12-2026 "])("reads %j as 2026-12-05", (text) => {
    expect(parseTypedDate(text)).toBe("2026-12-05");
  });

  it.each(["31-02-2026", "abc", "", "5-12-26", "2026-12-05", "32-01-2026", "10-13-2026"])("refuses %j", (text) => {
    expect(parseTypedDate(text)).toBeNull();
  });

  it("shows a day back as dd-mm-yyyy, and nothing for a non-day", () => {
    expect(dateText("2026-12-05")).toBe("05-12-2026");
    expect(dateText("")).toBe("");
  });

  it("steps by a day across a month and year end", () => {
    expect(stepDate("2026-11-30", 1)).toBe("2026-12-01");
    expect(stepDate("2026-12-01", -1)).toBe("2026-11-30");
    expect(stepDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(stepDate("2024-02-28", 1)).toBe("2024-02-29");
    expect(stepDate("", 1)).toBeNull();
  });
});
