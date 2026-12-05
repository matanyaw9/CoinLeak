// The Home charts' click rule (spec 48 A): parents open down, leaves go back to all, days are not running totals.

import { describe, expect, it } from "vitest";
import type { Category } from "@shared/types";
import { indexCategories } from "@/lib/categories";
import { clickOf, pathAfterClick, pathBack, tooltipIndex } from "./chart-click";

const cat = (id: number, parentId: number | null): Category =>
  ({ id, name: `c${id}`, parentId, kind: "expense", emoji: null, color: null, archived: false }) as Category;

// Food (1) holds Groceries (2) and Eating out (3); Eating out holds Cafes (4); Health (5) holds nothing.
const index = indexCategories([cat(1, null), cat(2, 1), cat(3, 1), cat(4, 3), cat(5, null)]);

describe("a click on a category", () => {
  it("opens one that holds others, one level down", () => {
    expect(clickOf(index, 1)).toEqual({ kind: "drill", id: 1 });
    expect(pathAfterClick([], index, 1)).toEqual([1]);
    expect(pathAfterClick([1], index, 3)).toEqual([1, 3]);
  });

  it("goes back to all categories on one that holds nothing", () => {
    expect(clickOf(index, 5)).toEqual({ kind: "all" });
    expect(pathAfterClick([1, 3], index, 4)).toEqual([]);
    expect(pathAfterClick([], index, 5)).toEqual([]);
  });

  it("treats uncategorized and Other as holding nothing", () => {
    expect(pathAfterClick([1], index, null)).toEqual([]);
    expect(pathAfterClick([1], index, undefined)).toEqual([]);
  });

  it("goes back one level at a time", () => {
    expect(pathBack([1, 3])).toEqual([1]);
    expect(pathBack([1])).toEqual([]);
    expect(pathBack([])).toEqual([]);
  });
});

describe("tooltipIndex", () => {
  it("reads Recharts' index, text or number, and nothing else", () => {
    expect(tooltipIndex("3")).toBe(3);
    expect(tooltipIndex(0)).toBe(0);
    expect(tooltipIndex(null)).toBeUndefined();
    expect(tooltipIndex("")).toBeUndefined();
    expect(tooltipIndex("x")).toBeUndefined();
  });
});
