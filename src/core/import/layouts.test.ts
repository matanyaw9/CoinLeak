import { describe, expect, it } from "vitest";
import { parseDateCell, parseMoneyCell } from "./cells";
import { findHeader, guessMapping, layoutHash } from "./layouts";

describe("parseMoneyCell", () => {
  it("reads the ways a bank writes an amount, as integer agorot", () => {
    const cases: [string, number][] = [
      ["1,234.50", 123450],
      ["-50", -5000],
      ["50-", -5000],
      ["(50)", -5000],
      ["₪ 1,234.50", 123450],
      ["\u200f-12.3 ₪", -1230],
      ["+7", 700],
      ["0.05 NIS", 5],
      [".5", 50],
      ["0.00", 0],
      ["19.990000", 1999],
      ["1,000,000", 100_000_000],
    ];
    for (const [text, agorot] of cases) expect(parseMoneyCell(text), text).toBe(agorot);
  });

  it("refuses what it could misread", () => {
    for (const text of ["", "-", "12,5", "1.234,50", "12.345", "abc", "05/03/2026", "1 of 3", "(-5)", "$50", "50 €", "£5"]) {
      expect(parseMoneyCell(text), text).toBeNull();
    }
  });
});

describe("parseDateCell", () => {
  it("reads both orders, short years, times and ISO days", () => {
    expect(parseDateCell("05/03/2026", "dmy")).toBe("2026-03-05");
    expect(parseDateCell("05/03/2026", "mdy")).toBe("2026-05-03");
    expect(parseDateCell("5.3.26", "dmy")).toBe("2026-03-05");
    expect(parseDateCell("05-03-2026 14:22", "dmy")).toBe("2026-03-05");
    expect(parseDateCell("2026-03-05", "mdy")).toBe("2026-03-05");
    expect(parseDateCell("31/02/2026", "dmy")).toBeNull();
    expect(parseDateCell('סה"כ', "dmy")).toBeNull();
    expect(parseDateCell("46086", "dmy")).toBeNull();
  });
});

describe("findHeader", () => {
  it("passes title lines and a summary box that looks like a header", () => {
    const rows = [
      ["דוח עסקאות", "", ""],
      ["כרטיס", "מועד", "מסגרת"],
      ["1234", "10/03/2026", "5000"],
      ["תאריך עסקה", "שם בית עסק", "סכום חיוב"],
      ["05/03/2026", "Cafe", "18"],
    ];
    expect(findHeader(rows)).toBe(3);
  });

  it("finds a header with unknown words, and nothing in a plain list", () => {
    expect(findHeader([["When", "What", "How much"], ["2026-03-05", "Cafe", "18"]])).toBe(0);
    expect(findHeader([["a", "b", "c"], ["d", "e", "f"]])).toBeNull();
    expect(findHeader([])).toBeNull();
  });
});

describe("guessMapping", () => {
  it("one signed Amount column, the running balance left out", () => {
    const header = ["Date", "Description", "Amount", "Balance"];
    const data = [
      ["05/03/2026", "Rent", "-4,000.00", "1,000.00"],
      ["13/03/2026", "Salary", "9,000.00", "10,000.00"],
      ["14/03/2026", "Cafe", "-18.00", "9,982.00"],
    ];
    expect(guessMapping(header, data)).toEqual({
      columns: ["date", "description", "amount", "skip"],
      outSign: "negative",
      dateOrder: "dmy",
    });
  });

  it("money out and money in columns, in Hebrew, with a value date", () => {
    const header = ["תאריך", "תאריך ערך", "תיאור", "אסמכתא", "חובה", "זכות", "יתרה"];
    const data = [["05/03/2026", "06/03/2026", "שכר דירה", "900100", "4000", "", "1000"]];
    expect(guessMapping(header, data).columns).toEqual(["date", "charged", "description", "skip", "out", "in", "skip"]);
  });

  it("a card file: purchases above zero, the billed amount over the original one", () => {
    const header = ["תאריך עסקה", "שם בית העסק", "סכום עסקה", "סכום חיוב", "מועד"];
    const data = [["05/03/2026", "Cafe", "5", "18.40", ""], ["06/03/2026", "Shop", "9", "33.00", ""]];
    const guess = guessMapping(header, data);
    expect(guess.columns).toEqual(["date", "description", "skip", "amount", "skip"]);
    expect(guess.outSign).toBe("positive");
  });

  it("a signed column named both ways is one amount", () => {
    const header = ["תאריך", "פרטים", "זכות/חובה"];
    expect(guessMapping(header, [["05/03/2026", "x", "50-"]]).columns).toEqual(["date", "description", "amount"]);
    expect(guessMapping(header, [["05/03/2026", "x", "50-"]]).outSign).toBe("negative");
  });

  it("guesses from the values when the words say nothing, and the month-first order", () => {
    const data = [
      ["03/25/2026", "Coffee shop", "50-"],
      ["03/26/2026", "Grocery store", "20-"],
    ];
    expect(guessMapping(["A", "B", "C"], data)).toEqual({
      columns: ["date", "description", "amount"],
      outSign: "negative",
      dateOrder: "mdy",
    });
  });
});

describe("layoutHash", () => {
  it("is of the header's words, not their spacing or direction marks", () => {
    expect(layoutHash(["Date", "Amount"])).toBe(layoutHash(["\u200fDate ", "Amount"]));
    expect(layoutHash(["Date", "Amount"])).not.toBe(layoutHash(["Amount", "Date"]));
  });
});
