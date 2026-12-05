import { describe, expect, it } from "vitest";
import type { RulePreview, TransactionRow } from "@shared/types";
import { s } from "@/strings";
import { offerBody, otherRows } from "./rule-offer";

const row = (id: number, categoryId: number | null) => ({ id, categoryId }) as TransactionRow;

/** Row 1 is the one just sorted (already in the category); the rest are as given. */
function preview(others: TransactionRow[], more: Partial<RulePreview> = {}): RulePreview {
  return {
    matches: others.length + 1,
    sample: [row(1, 5), ...others],
    handSet: [],
    more: 0,
    exceptions: [],
    alreadyHere: [1],
    higherRule: [],
    ...more,
  };
}

describe("otherRows", () => {
  it("counts the other matching rows and how many are uncategorized", () => {
    const p = preview([row(2, null), row(3, null), row(4, 9)]);
    expect(otherRows(p, 1)).toEqual({ others: 3, uncategorized: 2, about: false });
  });

  it("leaves out rows already in the category, rows a higher rule decides and exceptions", () => {
    const p = preview([row(2, null), row(3, 5), row(4, null), row(5, null)], { alreadyHere: [1, 3], higherRule: [4], exceptions: [5] });
    expect(otherRows(p, 1)).toEqual({ others: 1, uncategorized: 1, about: false });
  });

  it("is none when only the row just sorted matches", () => {
    expect(otherRows(preview([]), 1)).toEqual({ others: 0, uncategorized: 0, about: false });
  });

  it("past the listed rows, scales the count and says about", () => {
    // 500 listed: the one just sorted, 200 that would change (half uncategorized), 299 already in the category; 100 more not listed.
    const others = [...Array.from({ length: 200 }, (_, i) => row(10 + i, i % 2 === 0 ? null : 9)), ...Array.from({ length: 299 }, (_, i) => row(300 + i, 5))];
    const p = preview(others, { more: 100, matches: 600, alreadyHere: [1, ...others.slice(200).map((r) => r.id)] });
    expect(otherRows(p, 1)).toEqual({ others: 600 - 1 - 299, uncategorized: 150, about: true });
  });
});

describe("offerBody", () => {
  it("is the usual line when no other row changes, or the preview failed", () => {
    expect(offerBody(preview([]), 1)).toBe(s.rules.offerBody);
    expect(offerBody(null, 1)).toBe(s.rules.offerBody);
  });

  it("adds how many other rows it sorts, in plain words", () => {
    const many = preview([...Array.from({ length: 8 }, (_, i) => row(10 + i, null)), ...Array.from({ length: 4 }, (_, i) => row(30 + i, 9))]);
    expect(offerBody(many, 1)).toBe(`${s.rules.offerBody} Also sorts 12 other transactions, 8 of them uncategorized now.`);
    const allNew = preview([row(2, null), row(3, null)]);
    expect(offerBody(allNew, 1)).toBe(`${s.rules.offerBody} Also sorts 2 other transactions, all of them uncategorized now.`);
    expect(offerBody(preview([row(2, 9)]), 1)).toBe(`${s.rules.offerBody} Also sorts 1 other transaction.`);
    expect(offerBody(preview([row(2, null)]), 1)).toBe(`${s.rules.offerBody} Also sorts 1 other transaction, uncategorized now.`);
  });

  it("says about when only a sample was listed", () => {
    expect(s.rules.offerAlso(600, 150, true)).toBe("Also sorts about 600 other transactions, about 150 of them uncategorized now.");
  });
});
