// What counts as lines changing places, and so slides (F100).

import { describe, expect, it } from "vitest";
import type { Category } from "@shared/types";
import { placesOf } from "./use-sliding";

const category = (id: number, name: string, parentId: number | null = null): Category => ({
  id,
  parentId,
  name,
  kind: "expense",
  emoji: null,
  color: null,
  archived: false,
});

const before = [category(1, "Food"), category(2, "Bars", 1), category(3, "Lifestyle")];

describe("placesOf", () => {
  it("ignores a change that moves no line", () => {
    const renamed = before.map((c) => (c.id === 2 ? { ...c, name: "Pubs" } : c));
    expect(placesOf(renamed)).toBe(placesOf(before));
  });

  it("changes with a new parent, a new order, or a line gone", () => {
    const moved = before.map((c) => (c.id === 2 ? { ...c, parentId: 3 } : c));
    const reordered = [...before].reverse();
    for (const after of [moved, reordered, before.slice(1)]) expect(placesOf(after)).not.toBe(placesOf(before));
  });
});
