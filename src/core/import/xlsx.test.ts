import { describe, expect, it } from "vitest";
import { xlsx, zip } from "../testing/xlsx";
import { readXlsx } from "./xlsx";

/** The day numbers Excel gives these days. */
const MARCH_5 = 46086;

describe("readXlsx", () => {
  it("reads shared and inline strings, numbers, dates and a Hebrew header", () => {
    const rows = readXlsx(
      xlsx([
        ["תאריך", "שם בית העסק", "סכום"],
        [{ date: MARCH_5 }, "Aroma & Sons <1>", -18.5],
        [{ date: MARCH_5 + 0.75 }, { inline: "  מכולת  " }, 1234.5600000000002],
      ]),
    );
    expect(rows).toEqual([
      ["תאריך", "שם בית העסק", "סכום"],
      ["2026-03-05", "Aroma & Sons <1>", "-18.5"],
      ["2026-03-05", "  מכולת  ", "1234.56"],
    ]);
  });

  it("keeps an empty cell in the middle of a row, and an empty row", () => {
    expect(readXlsx(xlsx([["a", null, "c"], [], [1, 2]]))).toEqual([["a", "", "c"], [], ["1", "2"]]);
  });

  it("counts days as Excel does, with its 29 February 1900", () => {
    const day = (n: number) => readXlsx(xlsx([[{ date: n }]]))[0]?.[0];
    expect(day(1)).toBe("1900-01-01");
    expect(day(59)).toBe("1900-02-28");
    expect(day(61)).toBe("1900-03-01");
    expect(day(45292)).toBe("2024-01-01");
  });

  it("reads a sheet written with a namespace prefix, several runs and no cell places", () => {
    const book = zip({
      "xl/workbook.xml": `<x:workbook><x:sheets><x:sheet name="a" r:id="rId1"/></x:sheets></x:workbook>`,
      "xl/sharedStrings.xml": `<x:sst><x:si><x:r><x:t>Bank </x:t></x:r><x:r><x:t>fee &#x5E2;</x:t></x:r><x:rPh><x:t>no</x:t></x:rPh></x:si></x:sst>`,
      "xl/worksheets/sheet1.xml": `<x:worksheet><x:sheetData><x:row><x:c t="s"><x:v>0</x:v></x:c><x:c/><x:c t="str"><x:v>a &amp; b</x:v></x:c></x:row></x:sheetData></x:worksheet>`,
    });
    expect(readXlsx(book)).toEqual([["Bank fee ע", "", "a & b"]]);
  });

  it("refuses what is not an xlsx with its own code", () => {
    for (const bad of [Buffer.from("not a zip at all"), zip({ "word/document.xml": "<a/>" }), Buffer.alloc(0)]) {
      expect(() => readXlsx(bad)).toThrow("IMPORT_UNREADABLE");
    }
  });
});
