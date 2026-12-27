import { describe, expect, it } from "vitest";
import { readCsv } from "./csv";

describe("readCsv", () => {
  it("reads quotes, commas and line breaks inside quotes", () => {
    expect(readCsv('a,"b, ""c""",d\n"two\nlines",,x\n')).toEqual([
      ["a", 'b, "c"', "d"],
      ["two\nlines", "", "x"],
    ]);
  });

  it("takes a BOM, CRLF, empty lines and no line end at the end", () => {
    expect(readCsv("\uFEFFa,b\r\n\r\n1,2\r\n\r\n3,4")).toEqual([["a", "b"], ["1", "2"], ["3", "4"]]);
  });

  it("keeps empty fields at the end of a line, and of the file", () => {
    expect(readCsv("a,\n,b,")).toEqual([["a", ""], ["", "b", ""]]);
    expect(readCsv('a,""')).toEqual([["a", ""]]);
    expect(readCsv("")).toEqual([]);
  });

  it("refuses a quote that never closes, or text after one", () => {
    expect(readCsv('a,"b')).toBeNull();
    expect(readCsv('"a"b,c')).toBeNull();
  });
});
