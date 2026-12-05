// The pure rules of the picker's new-category form (spec 52).

import { describe, expect, it } from "vitest";
import type { Category, CategoryKind } from "@shared/types";
import { s } from "@/strings";
import { indexCategories } from "@/lib/categories";
import { insideChoices, newRowLabel, withKind } from "./category-quick-add";

const cat = (id: number, name: string, parentId: number | null = null, kind: CategoryKind = "expense"): Category => ({
  id,
  parentId,
  name,
  kind,
  emoji: null,
  color: null,
  archived: false,
});

const index = indexCategories([
  cat(1, "Groceries & Shop"),
  cat(2, "Groceries", 1),
  cat(3, "Weekly shop", 2),
  cat(4, "Local shop", 1),
  cat(5, "Transportation"),
  cat(6, "Savings & Investments", null, "transfer"),
  cat(7, "Savings", 6, "transfer"),
  cat(8, "Salary", null, "income"),
]);

describe("the + New category row", () => {
  it("is plain with nothing typed", () => {
    expect(newRowLabel(index, "")).toBe("+ New category");
    expect(newRowLabel(index, "   ")).toBe("+ New category");
  });

  it("quotes the typed name", () => {
    expect(newRowLabel(index, "Bakery")).toBe('+ New category "Bakery"');
    expect(newRowLabel(index, "  Bakery  ")).toBe(s.picker.newNamed("Bakery"));
  });

  it("drops the quote when a category has exactly that name, in any case", () => {
    expect(newRowLabel(index, "Groceries")).toBe("+ New category");
    expect(newRowLabel(index, "  weekly SHOP ")).toBe("+ New category");
    // Part of a name is not an exact match.
    expect(newRowLabel(index, "Grocer")).toBe('+ New category "Grocer"');
  });
});

describe("Inside", () => {
  it("offers same-kind categories at level 1 and 2 as full paths, in tree order", () => {
    expect(insideChoices(index, "expense")).toEqual([
      { id: 1, label: "Groceries & Shop" },
      { id: 2, label: "Groceries & Shop › Groceries" },
      { id: 4, label: "Groceries & Shop › Local shop" },
      { id: 5, label: "Transportation" },
    ]);
    expect(insideChoices(index, "transfer").map((c) => c.label)).toEqual(["Savings & Investments", "Savings & Investments › Savings"]);
  });

  it("never offers level 3", () => {
    expect(insideChoices(index, "expense").some((c) => c.id === 3)).toBe(false);
  });

  it("is empty for a kind with nothing in it", () => {
    expect(insideChoices(indexCategories([]), "income")).toEqual([]);
  });

  it("goes back to top level when the kind changes, and stays when it does not", () => {
    const form = { name: "Bakery", kind: "expense" as CategoryKind, parentId: 2 };
    expect(withKind(form, "income")).toEqual({ name: "Bakery", kind: "income", parentId: null });
    expect(withKind(form, "expense")).toBe(form);
  });
});
