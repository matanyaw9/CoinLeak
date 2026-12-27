import { describe, expect, it } from "vitest";
import { linesIn, offsetsOf, piecesOf } from "./windowed";

const HUNDRED = offsetsOf(Array<number>(100).fill(10));

describe("drawing only part of a list", () => {
  it("adds up where each line starts, tall lines included", () => {
    expect(offsetsOf([])).toEqual([0]);
    expect(offsetsOf([40, 65, 120])).toEqual([0, 40, 105, 225]);
  });

  it("picks the lines on screen with spare ones around them, in whole steps", () => {
    // Lines 50 to 60 are on screen; 4 spare makes 46 to 65, and steps of 8 make 40 to 72.
    expect(linesIn(HUNDRED, 500, 600, 4)).toEqual({ first: 40, last: 72 });
    // A scroll of one line draws the same ones.
    expect(linesIn(HUNDRED, 510, 610, 4)).toEqual({ first: 40, last: 72 });
  });

  it("stays inside the list above its top, past its end and when it is empty", () => {
    expect(linesIn(HUNDRED, -300, 100, 4)).toEqual({ first: 0, last: 16 });
    expect(linesIn(HUNDRED, 5_000, 5_100, 4)).toEqual({ first: 88, last: 100 });
    expect(linesIn(offsetsOf([]), 0, 100, 4)).toEqual({ first: 0, last: 0 });
  });

  it("fills what is left out with space, so the list keeps its full height", () => {
    const pieces = piecesOf(HUNDRED, { first: 40, last: 42 }, [3, 41, 99, 100, -1]);
    expect(pieces).toEqual([
      { from: 0, height: 30 },
      { line: 3 },
      { from: 4, height: 360 },
      { line: 40 },
      { line: 41 },
      { from: 42, height: 570 },
      { line: 99 },
    ]);
    expect(pieces.reduce((sum, p) => sum + ("line" in p ? 10 : p.height), 0)).toBe(1_000);
    expect(piecesOf(offsetsOf([]), { first: 0, last: 0 }, [0])).toEqual([]);
  });
});
