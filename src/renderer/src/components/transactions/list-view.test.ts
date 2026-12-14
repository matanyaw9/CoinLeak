import { describe, expect, it } from "vitest";
import type { Account, Category } from "@shared/types";
import { indexCategories } from "@/lib/categories";
import {
  chipsFor,
  clearFilters,
  clickColumn,
  columnOf,
  filteredColumns,
  groupsByDay,
  hasFilters,
  onlyCategory,
  readAmountRange,
  readView,
  sortArrow,
  toFilter,
  writeView,
} from "./list-view";

const cat = (id: number, name: string, parentId: number | null = null): Category => ({
  id,
  parentId,
  name,
  kind: "expense",
  emoji: null,
  color: null,
  archived: false,
  rowCount: 0,
  ruleCount: 0,
});
const index = indexCategories([cat(1, "Food"), cat(2, "Groceries", 1), cat(3, "Coffee", 1), cat(4, "Shopping")]);
const account: Account = {
  id: 7,
  provider: "visaCal",
  kind: "card",
  accountNumber: "4321",
  name: "My card",
  cardMode: "credit",
  lastSyncedAt: null,
  syncEnabled: true,
};
const month = { from: "2026-11-01", to: "2026-11-30" };
const view = (query: string) => readView(new URLSearchParams(query));

describe("list view", () => {
  it("reads Home's category links and every filter from the URL, ignoring junk", () => {
    expect(view("category=4")).toMatchObject({ categories: [4], sort: "date" });
    expect(view("category=none")).toMatchObject({ categories: [null] });
    expect(view("category=none,2,x,-1&account=7,7&flow=spending,nope&pending=1&review=1&sort=amount_desc")).toEqual({
      categories: [null, 2],
      accounts: [7],
      flows: ["spending"],
      paidWith: [],
      pending: true,
      review: true,
      sort: "amount_desc",
    });
    expect(view("sort=random").sort).toBe("date");
  });

  it("writes the view back and keeps other params", () => {
    const v = view("category=2&flow=income&sort=name");
    const out = writeView(new URLSearchParams("shot=hover&review=1"), v);
    expect(out.get("shot")).toBe("hover");
    expect(out.get("review")).toBeNull();
    expect(readView(out)).toEqual(v);
    expect(writeView(new URLSearchParams(), view("")).toString()).toBe("");
  });

  it("turns the view into one core filter", () => {
    expect(toFilter(view(""), index, { ...month, showBills: false })).toEqual({ ...month, hideInternal: true });
    expect(
      toFilter(view("category=1,none&account=7&flow=spending,savings&pending=1&review=1&sort=name"), index, {
        ...month,
        search: "cafe",
        showBills: false,
      }),
    ).toEqual({
      ...month,
      search: "cafe",
      categoryIds: [1, 2, 3, null],
      accountIds: [7],
      flows: ["spending", "refund", "transfer"],
      pending: true,
      needsReview: true,
      hideInternal: true,
      sort: "name",
    });
  });

  it("picking a category means it and everything under it, three levels down (spec 34)", () => {
    const deep = indexCategories([cat(1, "Food"), cat(2, "Groceries", 1), cat(5, "Weekly shop", 2), cat(3, "Coffee", 1)]);
    const filter = (q: string) => toFilter(view(q), deep, { ...month, showBills: false }).categoryIds;
    expect(filter("category=1")).toEqual([1, 2, 5, 3]);
    expect(filter("category=2")).toEqual([2, 5]);
    expect(filter("category=5")).toEqual([5]);
    expect(filter("category=2,5")).toEqual([2, 5]);
  });

  it("shows card bills when toggled or asked for as a kind", () => {
    expect(toFilter(view(""), index, { ...month, showBills: true }).hideInternal).toBeUndefined();
    expect(toFilter(view("flow=card_bills"), index, { ...month, showBills: false })).toMatchObject({ flows: ["internal"] });
    expect(toFilter(view("flow=card_bills"), index, { ...month, showBills: false }).hideInternal).toBeUndefined();
  });

  it("a click on a category sets exactly that filter, and clearing restores the list", () => {
    const start = view("category=2,4&flow=spending&sort=amount_asc");
    const only = onlyCategory(start, 3);
    expect(only).toEqual({ ...start, categories: [3] });
    expect(toFilter(only, index, { ...month, showBills: false }).categoryIds).toEqual([3]);
    expect(onlyCategory(view(""), 1).categories).toEqual([1]);
    const cleared = clearFilters(only);
    expect(hasFilters(cleared)).toBe(false);
    expect(cleared.sort).toBe("amount_asc");
    const { sort, ...rest } = toFilter(cleared, index, { ...month, showBills: false });
    expect(sort).toBe("amount_asc");
    expect(rest).toEqual(toFilter(view(""), index, { ...month, showBills: false }));
  });

  it("makes one chip per filter, each removing only itself", () => {
    const v = view("category=none,2&account=7&flow=ignored&pending=1&review=1");
    const chips = chipsFor(v, index, new Map([[7, account]]));
    expect(chips.map((c) => c.text)).toEqual(["Uncategorized", "Groceries", "My card", "Ignored", "Pending"]);
    expect(chips[1]?.remove.categories).toEqual([null]);
    expect(chips[2]?.remove.accounts).toEqual([]);
    expect(chips[4]?.remove).toEqual({ ...v, pending: false });
    expect(chipsFor(view("review=1"), index, new Map())).toEqual([]);
  });

  it("names the cash wallet Cash, and filters it by its account id", () => {
    const v = view("account=7,9");
    expect(chipsFor(v, index, new Map([[7, account]]), 9).map((c) => c.text)).toEqual(["My card", "Cash"]);
    expect(toFilter(v, index, { ...month, showBills: false }).accountIds).toEqual([7, 9]);
  });
});

describe("sorting from the column headers (spec 31)", () => {
  it("a click on another column sorts by it; on the active one it flips", () => {
    expect(clickColumn("date", "date")).toBe("date_asc");
    expect(clickColumn("date_asc", "date")).toBe("date");
    expect(clickColumn("date", "amount")).toBe("amount_desc");
    expect(clickColumn("amount_desc", "amount")).toBe("amount_asc");
    expect(clickColumn("amount_asc", "amount")).toBe("amount_desc");
    expect(clickColumn("amount_asc", "name")).toBe("name");
    expect(clickColumn("name", "name")).toBe("name_desc");
    expect(clickColumn("name_desc", "name")).toBe("name");
    expect(clickColumn("name_desc", "date")).toBe("date");
  });

  it("marks the active column and its direction, and groups by day for either date order", () => {
    expect((["date", "date_asc", "name", "name_desc", "amount_desc", "amount_asc"] as const).map((s) => columnOf(s))).toEqual([
      "date",
      "date",
      "name",
      "name",
      "amount",
      "amount",
    ]);
    expect(sortArrow("date")).toBe("down");
    expect(sortArrow("date_asc")).toBe("up");
    expect(sortArrow("amount_desc")).toBe("down");
    expect(sortArrow("name")).toBe("up");
    expect(groupsByDay("date")).toBe(true);
    expect(groupsByDay("date_asc")).toBe(true);
    expect(groupsByDay("amount_desc")).toBe(false);
    expect(groupsByDay("name")).toBe(false);
  });

  it("every header order survives the URL round trip and reaches core", () => {
    for (const sort of ["date", "date_asc", "name", "name_desc", "amount_desc", "amount_asc"] as const) {
      const out = writeView(new URLSearchParams("category=4"), { ...view("category=4"), sort });
      expect(readView(out).sort).toBe(sort);
      expect(out.get("sort")).toBe(sort === "date" ? null : sort);
      expect(toFilter(readView(out), index, { ...month, showBills: false }).sort).toBe(sort === "date" ? undefined : sort);
    }
  });
});

describe("the Category column sorts (owner, 2026-12-05)", () => {
  it("A to Z first, a second click flips it, and it is not grouped by day", () => {
    expect(clickColumn("date", "category")).toBe("category");
    expect(clickColumn("category", "category")).toBe("category_desc");
    expect(columnOf("category_desc")).toBe("category");
    expect(sortArrow("category")).toBe("up");
    expect(sortArrow("category_desc")).toBe("down");
    expect(groupsByDay("category")).toBe(false);
  });

  it("is kept in the address like the other sorts", () => {
    const view = readView(new URLSearchParams("sort=category_desc"));
    expect(view.sort).toBe("category_desc");
  });
});

// Spec 55: the Paid with filter, kept in the address as `paid=bit,none`.
describe("paid with filter", () => {
  it("reads and writes the address, ignoring junk", () => {
    expect(view("paid=bit,none,paybox,bitcoin,bit").paidWith).toEqual(["bit", null, "paybox"]);
    expect(view("").paidWith).toEqual([]);
    const v = view("paid=cash,none&sort=name");
    const out = writeView(new URLSearchParams("shot=x"), v);
    expect(out.get("paid")).toBe("cash,none");
    expect(readView(out)).toEqual(v);
    expect(writeView(new URLSearchParams("paid=bit"), { ...v, paidWith: [] }).has("paid")).toBe(false);
  });

  it("turns into the core filter, null meaning not set", () => {
    expect(toFilter(view("paid=bit,none"), index, { ...month, showBills: true }).paidWith).toEqual(["bit", null]);
    expect(toFilter(view(""), index, { ...month, showBills: true }).paidWith).toBeUndefined();
  });

  it("has a chip each that takes only itself off, counts as a filter, and clears with the rest", () => {
    const v = view("paid=bit,none&flow=income");
    const chips = chipsFor(v, index, new Map());
    expect(chips.map((c) => c.text)).toEqual(["Income", "Paid with Bit", "Paid with: not set"]);
    const bit = chips.find((c) => c.key === "pbit");
    expect(bit?.paidWith).toBe("bit");
    expect(bit?.remove.paidWith).toEqual([null]);
    expect(hasFilters(view("paid=none"))).toBe(true);
    expect(clearFilters(v).paidWith).toEqual([]);
  });
});

// Spec 62: days inside the period and a range of amounts.
describe("date and amount ranges", () => {
  const filter = (query: string) => toFilter(view(query), index, { ...month, showBills: false });

  it("reads and writes the address, ignoring junk", () => {
    expect(view("day_from=2026-11-05&day_to=2026-11-10&min=5000&max=20000")).toMatchObject({
      dayFrom: "2026-11-05",
      dayTo: "2026-11-10",
      amountMin: 5000,
      amountMax: 20000,
    });
    const junk = view("day_from=2026-02-30&day_to=soon&min=-5&max=1.5");
    expect([junk.dayFrom, junk.dayTo, junk.amountMin, junk.amountMax]).toEqual([undefined, undefined, undefined, undefined]);
    // A range that runs backwards would be refused by core.
    expect(view("min=200&max=100")).toMatchObject({ amountMin: undefined, amountMax: undefined });
    const v = view("day_from=2026-11-05&min=0&sort=name");
    const out = writeView(new URLSearchParams("shot=x"), v);
    expect(out.toString()).toBe("shot=x&day_from=2026-11-05&min=0&sort=name");
    expect(readView(out)).toEqual(v);
    expect(writeView(out, clearFilters(v)).toString()).toBe("shot=x&sort=name");
  });

  it("chosen days narrow the shown period and never widen it", () => {
    expect(filter("day_from=2026-11-05&day_to=2026-11-10")).toMatchObject({ from: "2026-11-05", to: "2026-11-10" });
    expect(filter("day_from=2026-11-05")).toMatchObject({ from: "2026-11-05", to: "2026-11-30" });
    expect(filter("day_to=2026-11-10")).toMatchObject({ from: "2026-11-01", to: "2026-11-10" });
    expect(filter("day_from=2026-10-20&day_to=2026-12-20")).toMatchObject(month);
    // Days of another month leave an empty range, so nothing is listed.
    expect(filter("day_from=2026-10-05&day_to=2026-10-10")).toMatchObject({ from: "2026-11-01", to: "2026-10-10" });
  });

  it("passes the amounts to core in agorot, each end on its own", () => {
    expect(filter("min=5000&max=20000")).toMatchObject({ amountMin: 5000, amountMax: 20000 });
    expect(filter("min=5000")).toEqual({ ...month, hideInternal: true, amountMin: 5000 });
    expect(filter("max=0")).toEqual({ ...month, hideInternal: true, amountMax: 0 });
  });

  it("reads the amount boxes: shekels with decimals, empty is no limit", () => {
    expect(readAmountRange("50", "200.5")).toEqual({ min: 5000, max: 20050 });
    expect(readAmountRange(" ", "1,200")).toEqual({ min: undefined, max: 120000 });
    expect(readAmountRange("12.34", "")).toEqual({ min: 1234, max: undefined });
    expect(readAmountRange("", "")).toEqual({ min: undefined, max: undefined });
    expect(readAmountRange("7", "7")).toEqual({ min: 700, max: 700 });
    expect(readAmountRange("200", "50")).toEqual({ problem: "order" });
    expect(readAmountRange("abc", "50")).toEqual({ problem: "amount" });
    expect(readAmountRange("", "-3")).toEqual({ problem: "amount" });
    expect(readAmountRange("1.234", "")).toEqual({ problem: "amount" });
  });

  it("names each range on its chip, which takes only itself off", () => {
    const texts = (query: string) => chipsFor(view(query), index, new Map()).map((c) => c.text);
    expect(texts("min=5000&max=20000")).toEqual(["₪50 to ₪200"]);
    expect(texts("min=5000")).toEqual(["From ₪50"]);
    expect(texts("max=20050")).toEqual(["Up to ₪200.50"]);
    expect(texts("day_from=2026-11-05&day_to=2026-11-10")).toEqual(["05-11-2026 to 10-11-2026"]);
    expect(texts("day_from=2026-11-05")).toEqual(["From 05-11-2026"]);
    expect(texts("day_to=2026-11-10")).toEqual(["Up to 10-11-2026"]);
    const v = view("day_from=2026-11-05&min=100&flow=income");
    const chips = chipsFor(v, index, new Map());
    expect(chips.map((c) => c.key)).toEqual(["days", "fincome", "amount"]);
    expect(chips[0]?.remove).toEqual({ ...v, dayFrom: undefined });
    expect(chips[2]?.remove).toEqual({ ...v, amountMin: undefined });
  });

  it("has a chip for the search text, which empties the box and keeps the view", () => {
    const v = view("flow=income");
    const chip = chipsFor(v, index, new Map(), null, " cafe ").find((c) => c.key === "search");
    expect(chip).toMatchObject({ text: "Search: cafe", clearsSearch: true, remove: v });
    expect(chipsFor(v, index, new Map(), null, "  ").map((c) => c.key)).toEqual(["fincome"]);
  });

  it("marks the columns that have an active filter", () => {
    const on = (query: string, search = "") =>
      Object.entries(filteredColumns(view(query), search))
        .filter(([, yes]) => yes)
        .map(([column]) => column);
    expect(on("")).toEqual([]);
    expect(on("day_to=2026-11-10")).toEqual(["date"]);
    expect(on("", "cafe")).toEqual(["name"]);
    expect(on("review=1")).toEqual(["name"]);
    expect(on("category=none&account=7")).toEqual(["category", "account"]);
    expect(on("paid=bit")).toEqual(["account"]);
    expect(on("flow=income")).toEqual(["amount"]);
    expect(on("max=100")).toEqual(["amount"]);
    expect(hasFilters(view("min=100"))).toBe(true);
    expect(hasFilters(view("sort=name"))).toBe(false);
  });
});
