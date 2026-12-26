import { describe, expect, it } from "vitest";
import type { PaymentSort, ScrapedTransaction, SharedImportInput, SharedItem, TransactionRow } from "@shared/types";
import type { Db } from "../db";
import {
  addManualTransaction,
  createCategory,
  emptyTrash,
  exportTransactionsCsv,
  ingest,
  listTransactions,
  listTransactionsWithDays,
  periodSummary,
  restoreTransactions,
  setInternalByUser,
  trashTransactions,
  updateTransactions,
} from "../ledger";
import { flagsOf, flowOf } from "../ledger/flow";
import { countedOf, toShekels } from "../ledger/shared-match";
import { bank, card, categoryId, idOf, newDb, NOW, snapshot, txn } from "../testing/ledger";
import { createRule } from "../rules";
import { importShared, listSharedGroups, removeSharedGroup } from "./shared";
import { setSharedCategoryFor, endBackRule, matchShared, restoreSharedMatches, setSharedBack, setSharedOwn, sharedCandidates, sharedItems, unmatchShared } from "./shared-links";

const YEAR = { from: "2026-01-01", to: "2026-12-31" };

/** One line of a two person export: `net` is mine. */
const line = (date: string, what: string, cost: number, net: number, currency = "ILS", category = "General"): string =>
  [date, what, category, cost.toFixed(2), currency, net.toFixed(2), (-net).toFixed(2)].join(",");

function file(lines: string[]): string {
  const totals = new Map<string, number>();
  for (const l of lines) {
    const [, , , , currency = "", net = "0"] = l.split(",");
    totals.set(currency, (totals.get(currency) ?? 0) + Number(net));
  }
  return [
    "Date,Description,Category,Cost,Currency,Dana Test,Omer Sample",
    ...lines,
    ...[...totals].map(([c, net]) => `2026-03-31,Total balance, , ,${c},${net.toFixed(2)},${(-net).toFixed(2)}`),
  ].join("\n");
}

/** The import, and Accept all. */
function put(db: Db, lines: string[], rates: SharedImportInput["rates"] = []) {
  const done = load(db, lines, rates);
  acceptAll(db);
  return done;
}

function acceptAll(db: Db): void {
  const pairs = sharedItems(db).flatMap((i) => (i.state === "open" && i.payment ? [{ id: i.id, bankId: i.payment.id }] : []));
  if (pairs.length > 0) matchShared(db, pairs);
}

function load(db: Db, lines: string[], rates: SharedImportInput["rates"] = []) {
  return importShared(db, { text: file(lines), me: "Dana Test", group: "Flat", startDate: null, categories: [], rates }, NOW);
}

function dbWith(...rows: ScrapedTransaction[]): Db {
  const db = newDb();
  add(db, txn({ date: "2026-01-01", amount: -100, description: "FEE" }), ...rows);
  return db;
}
const add = (db: Db, ...rows: ScrapedTransaction[]) => ingest(db, [bank(rows)], { now: NOW, judgePending: false });
const pay = (date: string, amount: number, description: string, more: Partial<ScrapedTransaction> = {}) => txn({ date, amount, description, ...more });

const find = (db: Db, description: string): TransactionRow | undefined => listTransactions(db).find((r) => r.description === description);
/** Newest first; the page's own order is by match. */
const itemsByDate = (db: Db) => sharedItems(db).sort((a, b) => b.date.localeCompare(a.date));
const open = (db: Db) => itemsByDate(db).filter((i) => i.state === "open").map((i) => i.description);
const state = (db: Db, description: string): SharedItem["state"] | undefined => sharedItems(db).find((i) => i.description === description)?.state;
const names = (db: Db, id: number, search = "") => sharedCandidates(db, id, { search }).map((p) => p.description);
const spending = (db: Db) => periodSummary(db, YEAR).spending - 100;
const makeRent = (db: Db): number => {
  createCategory(db, { name: "Rent", kind: "expense", parentId: null, emoji: "🔑", color: "#112233" });
  return categoryId(db, "Rent");
};
const income = (db: Db) => periodSummary(db, YEAR).income;

describe("matching what I paid (spec 65)", () => {
  it("the whole story counts as my share: a dinner, one a friend paid, and the settle-up between them", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"), pay("2026-02-20", 30_000, "BIT"));
    updateTransactions(db, [idOf(db, "BIT")], { categoryId: categoryId(db, "Groceries") });
    put(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-05", "Pizza", 200, -100), line("2026-02-19", "Omer paid Dana", 300, -300, "ILS", "Payment")]);
    expect(spending(db)).toBe(30_000);
    expect(income(db)).toBe(0);
    expect(find(db, "BIT")).toMatchObject({ flow: "internal", counted: 0, amount: 30_000, match: { kind: "payment" } });
    expect(find(db, "Settle-up")).toBeUndefined();
    expect(find(db, "RESTAURANT")).toMatchObject({ counted: -20_000, match: { description: "Dinner" } });
  });

  it("matches a settle-up I sent", () => {
    const db = dbWith(pay("2026-02-20", -10_000, "BIT"));
    put(db, [line("2026-02-05", "Pizza", 200, -100), line("2026-02-19", "Dana paid Omer", 100, 100, "ILS", "Payment")]);
    expect(find(db, "BIT")).toMatchObject({ flow: "internal", counted: 0 });
    expect(spending(db)).toBe(10_000);
  });

  it("suggests cash typed by hand and a card, whichever comes first, and changes nothing until accepted", () => {
    const db = dbWith();
    load(db, [line("2026-02-01", "Dinner", 60, 30), line("2026-02-08", "Taxi", 40, 20)]);
    expect(open(db)).toEqual(["Taxi", "Dinner"]);
    addManualTransaction(db, { date: "2026-02-01", amount: -6_000, description: "cash", categoryId: null, note: null }, NOW);
    ingest(db, [card("1234", [pay("2026-02-08", -4_000, "CAB")])], { now: NOW });
    expect(itemsByDate(db).map((i) => [i.state, i.payment?.description])).toEqual([["open", "CAB"], ["open", "cash"]]);
    expect(spending(db)).toBe(10_000);
    acceptAll(db);
    expect(find(db, "cash")?.counted).toBe(-3_000);
    expect(find(db, "CAB")?.counted).toBe(-2_000);
    expect(open(db)).toEqual([]);
  });

  it("suggests nothing when several payments fit, or several expenses fit one payment", () => {
    const db = dbWith(pay("2026-02-01", -5_000, "A"), pay("2026-02-02", -5_000, "B"), pay("2026-02-10", -7_000, "C"));
    const done = load(db, [line("2026-02-02", "Lunch", 50, 25), line("2026-02-10", "Drinks", 70, 35), line("2026-02-11", "Snacks", 70, 35)]);
    expect(done).toMatchObject({ matched: 0, toMatch: 3 });
    expect(sharedItems(db).every((i) => i.payment === null)).toBe(true);
    expect(spending(db)).toBe(17_000);
    // They wait on their own screen, not among the transactions.
    expect(listTransactions(db).some((r) => r.shared)).toBe(false);
  });

  it("looks from 14 days before to 3 days after", () => {
    const lines = [line("2026-02-20", "Dinner", 60, 30)];
    for (const [day, found] of [["2026-02-05", false], ["2026-02-06", true], ["2026-02-23", true], ["2026-02-24", false]] as const) {
      const db = dbWith(pay(day, -6_000, "X"));
      put(db, lines);
      expect(find(db, "X")?.match !== undefined, day).toBe(found);
    }
  });

  it("leaves alone card bills, ignored rows and installments", () => {
    const db = dbWith(pay("2026-02-01", -6_000, "X"), pay("2026-02-02", -8_000, "Y", { installment: { number: 1, total: 3 } }));
    updateTransactions(db, [idOf(db, "X")], { excluded: true });
    put(db, [line("2026-02-01", "Dinner", 60, 30), line("2026-02-02", "Sofa", 80, 40)]);
    expect(listTransactions(db).some((r) => r.match)).toBe(false);
    // Counting it again lets it match.
    updateTransactions(db, [idOf(db, "X")], { excluded: false });
    acceptAll(db);
    expect(find(db, "X")?.counted).toBe(-3_000);
    setInternalByUser(db, [idOf(db, "Y")], true);
    expect(find(db, "Y")?.match).toBeUndefined();
  });

  it("a foreign purchase keeps the shekels of its card, split like the expense", () => {
    const db = dbWith(pay("2026-02-01", -84_210, "HOTEL", { originalAmount: -20_000, originalCurrency: "CHF" }));
    put(db, [line("2026-02-01", "Hotel", 200, 100, "CHF"), line("2026-02-02", "Dinner", 80, -40, "CHF")]);
    expect(find(db, "HOTEL")?.counted).toBe(-42_105);
    expect(find(db, "Dinner")?.amount).toBe(-16_842);
  });

  it("a pending charge that settles at another price keeps its match and splits the new price", () => {
    const foreign = { originalAmount: -20_000, originalCurrency: "CHF" };
    const db = dbWith(pay("2026-02-01", 0, "HOTEL", { ...foreign, status: "pending" }));
    put(db, [line("2026-02-01", "Hotel", 200, 100, "CHF")]);
    expect(find(db, "HOTEL")?.counted).toBe(0);
    add(db, pay("2026-02-01", -80_000, "HOTEL", { ...foreign, status: "completed" }));
    expect(find(db, "HOTEL")).toMatchObject({ amount: -80_000, counted: -40_000 });
  });

  it("the days, the CSV file and the summary all add up the share", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    put(db, [line("2026-02-01", "Dinner", 600, 400)]);
    expect(listTransactionsWithDays(db).days.find((d) => d.date === "2026-02-01")?.spent).toBe(20_000);
    expect(periodSummary(db, YEAR).byParent.reduce((t, c) => t + c.amount, 0)).toBe(20_100);
    const csv = exportTransactionsCsv(db).text.split("\r\n").find((l) => l.includes("RESTAURANT"));
    expect(csv).toContain("-600.00");
    expect(csv?.endsWith(",-200.00")).toBe(true);
  });

  it("never writes on a bank row", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"), pay("2026-02-20", 40_000, "BIT"));
    const before = snapshot(db);
    put(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-20", "x", 400, -400, "ILS", "Payment")]);
    expect(snapshot(db).slice(0, before.length)).toEqual(before);
  });

  it("a matched settle-up's flow agrees with flowOf", () => {
    const db = dbWith(pay("2026-02-20", 40_000, "BIT"));
    put(db, [line("2026-02-20", "x", 400, -400, "ILS", "Payment")]);
    const facts = { trashed: false, gone: false, goneCounted: false, excluded: false, internal: false, categoryKind: null, categoryId: null, categorySource: null, possibleCardBill: false };
    const bit = { ...facts, amount: 40_000, settleUp: true };
    expect(find(db, "BIT")).toMatchObject({ flow: flowOf(bit), flags: flagsOf(bit) });
  });

  it("a matched payment is found under its group too", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    const { accountId } = put(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-05", "Pizza", 200, -100)]);
    expect(listTransactions(db, { accountIds: [accountId] }).map((r) => r.description)).toEqual(["Pizza", "RESTAURANT"]);
  });
});

describe("when the group or the bank changes", () => {
  it("an edited expense changes the share; one that left gives the payment back in full", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    put(db, [line("2026-02-01", "Dinner", 600, 400)]);
    put(db, [line("2026-02-01", "Dinner", 600, 300)]);
    expect(find(db, "RESTAURANT")?.counted).toBe(-30_000);
    put(db, [line("2026-02-09", "Other", 10, -5)]);
    expect(find(db, "RESTAURANT")).toMatchObject({ counted: -60_000 });
    // It never counted by itself, so nothing is left to decide.
    expect(sharedItems(db)).toEqual([]);
    expect(find(db, "Dinner")).toBeUndefined();
    put(db, [line("2026-02-01", "Dinner", 600, 400)]);
    expect(find(db, "RESTAURANT")?.counted).toBe(-20_000);
    expect(listSharedGroups(db)[0]).toMatchObject({ matched: 1, toMatch: 0 });
  });

  it("a trashed payment counts nowhere and comes back matched; once deleted, the expense waits", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    put(db, [line("2026-02-01", "Dinner", 600, 400)]);
    const id = idOf(db, "RESTAURANT");
    trashTransactions(db, [id]);
    expect(spending(db)).toBe(0);
    expect(find(db, "Dinner")).toBeUndefined();
    restoreTransactions(db, [id]);
    expect(spending(db)).toBe(20_000);
    trashTransactions(db, [id]);
    emptyTrash(db);
    expect(open(db)).toEqual(["Dinner"]);
  });

  it("removing the group puts every total back", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"), pay("2026-02-20", 40_000, "BIT"));
    const before = { rows: snapshot(db), summary: periodSummary(db, YEAR), list: listTransactions(db) };
    const { accountId } = put(db, [line("2026-02-01", "Dinner", 600, 400), line("2026-02-20", "x", 400, -400, "ILS", "Payment")]);
    removeSharedGroup(db, accountId);
    expect({ rows: snapshot(db), summary: periodSummary(db, YEAR), list: listTransactions(db) }).toEqual(before);
  });
});

describe("what the user decides", () => {
  it("offers the nearest amounts first, only money the right way, and shows what is taken", () => {
    const db = dbWith(
      pay("2026-02-01", -5_000, "SAME FAR"),
      pay("2026-02-03", -5_000, "SAME NEAR"),
      pay("2026-02-02", -5_500, "WITH TIP"),
      pay("2026-02-02", 5_000, "MONEY IN"),
      pay("2025-11-02", -5_100, "OLD ONE"),
    );
    load(db, [line("2026-02-03", "Lunch", 50, 25)]);
    const id = idOf(db, "Lunch");
    expect(names(db, id)).toEqual(["SAME NEAR", "SAME FAR", "WITH TIP", "FEE"]);
    expect(sharedCandidates(db, id).map((p) => p.exact)).toEqual([true, true, false, false]);
    // A search looks at every date, by words or amount.
    expect(names(db, id, "old")).toEqual(["OLD ONE"]);
    expect(names(db, id, "51")).toEqual(["OLD ONE"]);
    expect(names(db, id, "money")).toEqual([]);
    expect(names(db, id, "%")).toEqual([]);
    // The tip is shared like the rest.
    matchShared(db, [{ id, bankId: idOf(db, "WITH TIP") }]);
    expect(find(db, "WITH TIP")?.counted).toBe(-2_750);
    expect(sharedCandidates(db, id)[0]).toMatchObject({ description: "WITH TIP", matchedTo: { id, description: "Lunch" } });
  });

  it("lists the best matches first, with who was in each", () => {
    const db = dbWith(pay("2026-02-20", -5_100, "NEARLY"), pay("2026-02-02", -7_000, "EXACT"));
    load(db, [line("2026-02-25", "Far off", 999, 500), line("2026-02-21", "Close", 50, 25), line("2026-02-02", "Same", 70, 35)]);
    const items = sharedItems(db);
    expect(items.map((i) => i.description)).toEqual(["Same", "Close", "Far off"]);
    expect(items[0]).toMatchObject({ category: "General", people: [{ name: "Omer Sample", net: -3_500 }] });
    // Nearly the amount a day away beats a closer amount weeks away.
    add(db, pay("2026-03-30", -5_010, "WEEKS AWAY"));
    expect(names(db, items[1]?.id as number)[0]).toBe("NEARLY");
  });

  it("filters payments by category, with everything under it and on any date", () => {
    const db = dbWith(pay("2026-02-02", -7_000, "NEAR SHOP"), pay("2026-02-03", -7_000, "NOT SORTED"), pay("2026-11-20", -8_000, "FAR SHOP"));
    createCategory(db, { name: "Outer", kind: "expense", parentId: null, emoji: null, color: "#112233" });
    const parent = categoryId(db, "Outer");
    createCategory(db, { name: "Inner", kind: "expense", parentId: parent, emoji: null, color: null });
    const child = categoryId(db, "Inner");
    updateTransactions(db, [idOf(db, "NEAR SHOP")], { categoryId: parent });
    updateTransactions(db, [idOf(db, "FAR SHOP")], { categoryId: child });
    load(db, [line("2026-02-01", "Same", 70, 35)]);
    const id = idOf(db, "Same");
    const listed = (search: string, categoryIds: (number | null)[]) => sharedCandidates(db, id, { search, categoryIds }).map((p) => p.description);
    expect(listed("", [parent])).toEqual(["NEAR SHOP", "FAR SHOP"]);
    expect(listed("", [child])).toEqual(["FAR SHOP"]);
    expect(listed("near", [parent])).toEqual(["NEAR SHOP"]);
    expect(listed("", [null])).toContain("NOT SORTED");
    expect(listed("", [null])).not.toContain("NEAR SHOP");
    expect(sharedCandidates(db, id, { categoryIds: [child] })[0]).toMatchObject({ categoryId: child, categorySource: "user" });
    expect(() => sharedCandidates(db, id, { categoryIds: [0] })).toThrow();
  });

  it("sorts payments, also by the closest date, before it cuts a long list", () => {
    const db = dbWith(pay("2026-02-28", -7_000, "EXACT"), pay("2026-02-10", -900_000, "SAME DAY"), pay("2026-02-08", -800_000, "TWO DAYS"));
    for (let n = 0; n < 70; n++) add(db, pay("2026-02-20", -7_100 - n, `FILLER ${n}`));
    load(db, [line("2026-02-10", "Same", 70, 35)]);
    const id = idOf(db, "Same");
    const by = (sort: PaymentSort) => sharedCandidates(db, id, { sort }).map((p) => p.description);
    expect(by("match")[0]).toBe("EXACT");
    expect(by("match")).not.toContain("SAME DAY");
    expect(by("closest").slice(0, 3)).toEqual(["SAME DAY", "TWO DAYS", "FILLER 0"]);
    expect(by("closest")).toContain("EXACT");
    expect(by("largest").slice(0, 2)).toEqual(["SAME DAY", "TWO DAYS"]);
    expect(by("newest")[0]).toBe("EXACT");
    expect(by("oldest")[0]).toBe("FEE");
  });

  it("never suggests a payment when several people paid for someone else", () => {
    const db = dbWith(pay("2026-02-05", -10_000, "SOMETHING ELSE"));
    const text = [
      "Date,Description,Category,Cost,Currency,Dana Test,Omer Sample,Rona Example",
      "2026-02-05,Rent balance,Rent,200.00,ILS,100.00,100.00,-200.00",
      "2026-03-31,Total balance, , ,ILS,100.00,100.00,-200.00",
    ].join("\n");
    importShared(db, { text, me: "Dana Test", group: "Flat", startDate: null, categories: [], rates: [] }, NOW);
    expect(sharedItems(db)[0]).toMatchObject({ share: 0, alike: 1, payment: null });
  });

  it("a payment matched to the wrong expense is offered, moves, and Undo moves it back", () => {
    const db = dbWith(pay("2026-02-01", -9_000, "WATER CO"));
    put(db, [line("2026-01-30", "Water January", 90, 60)]);
    expect(state(db, "Water January")).toBe("matched");
    load(db, [line("2026-01-30", "Water January", 90, 60), line("2026-02-03", "Water February", 90, 60)]);
    const [january, february] = [idOf(db, "Water January"), idOf(db, "Water February")];
    const bankId = idOf(db, "WATER CO");
    expect(sharedCandidates(db, february)[0]).toMatchObject({ id: bankId, exact: true, matchedTo: { id: january, description: "Water January" } });

    const { before } = matchShared(db, [{ id: february, bankId }]);
    expect(open(db)).toEqual(["Water January"]);
    expect(find(db, "WATER CO")).toMatchObject({ counted: -3_000, match: { id: february } });
    restoreSharedMatches(db, before);
    expect(open(db)).toEqual(["Water February"]);
    expect(find(db, "WATER CO")?.match?.id).toBe(january);
  });

  it("an undone match is not suggested again, and Undo of that brings it back", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"));
    const lines = [line("2026-02-01", "Dinner", 600, 400)];
    put(db, lines);
    const { before } = unmatchShared(db, idOf(db, "Dinner"));
    put(db, lines);
    add(db, pay("2026-02-25", -1, "NEW"));
    expect(find(db, "RESTAURANT")).toMatchObject({ counted: -60_000 });
    expect(sharedItems(db)[0]).toMatchObject({ state: "open", payment: null });
    expect(() => unmatchShared(db, idOf(db, "Dinner"))).toThrow();
    restoreSharedMatches(db, before);
    expect(find(db, "RESTAURANT")?.counted).toBe(-20_000);
  });

  it("'not in CoinLeak' makes the Splitwise row the transaction, sorted by the rules, until it is matched", () => {
    const db = dbWith();
    load(db, [line("2026-02-01", "Dinner", 600, 400)]);
    const food = categoryId(db, "Food");
    createRule(db, {
      name: "Dinner",
      enabled: true,
      join: "all",
      conditions: [{ kind: "text", field: "description", mode: "contains", values: ["Dinner"] }],
      setCategoryId: food,
      setExcluded: null,
    });
    const id = idOf(db, "Dinner");
    expect(spending(db)).toBe(0);
    setSharedOwn(db, id, true);
    expect(find(db, "Dinner")).toMatchObject({ amount: -20_000, flow: "spending", categoryId: food });
    expect(state(db, "Dinner")).toBe("out");
    add(db, pay("2026-02-01", -60_000, "RESTAURANT"));
    expect(sharedItems(db)[0]?.payment).toBeNull();
    const { before } = matchShared(db, [{ id, bankId: idOf(db, "RESTAURANT") }]);
    expect(spending(db)).toBe(20_000);
    expect(find(db, "Dinner")).toBeUndefined();
    restoreSharedMatches(db, before);
    expect(state(db, "Dinner")).toBe("out");
    setSharedOwn(db, id, false);
    expect(open(db)).toEqual(["Dinner"]);
  });

  it("with several payers, the payment says what I paid; left out, it counts as nothing", () => {
    const db = dbWith(pay("2026-02-01", -50_000, "MY PART"));
    const text = [
      "Date,Description,Category,Cost,Currency,Dana Test,Omer Sample,Rona Example",
      "2026-02-01,Sofa,Furniture,900.00,ILS,200.00,100.00,-300.00",
      "2026-03-31,Total balance, , ,ILS,200.00,100.00,-300.00",
    ].join("\n");
    importShared(db, { text, me: "Dana Test", group: "Flat", startDate: null, categories: [], rates: [] }, NOW);
    const id = idOf(db, "Sofa");
    expect(sharedItems(db)[0]).toMatchObject({ money: null, share: null, cost: 90_000 });
    setSharedOwn(db, id, true);
    expect(find(db, "Sofa")).toMatchObject({ flow: "internal", amount: 0 });
    matchShared(db, [{ id, bankId: idOf(db, "MY PART") }]);
    expect(find(db, "MY PART")?.counted).toBe(-30_000);
  });

  it("rent the flat does not split equally: what I am owed each month lowers my rent, now and in later imports", () => {
    const db = dbWith(pay("2026-01-02", -600_000, "RENT CHECK"));
    const rent = makeRent(db);
    updateTransactions(db, [idOf(db, "RENT CHECK")], { categoryId: rent });
    // Dana and Omer each put in 100 for Rona, whose room is bigger. No money moved.
    const load3 = (months: string[]) =>
      importShared(db, {
        text: [
          "Date,Description,Category,Cost,Currency,Dana Test,Omer Sample,Rona Example",
          ...months.map((m) => `2026-${m}-05,Rent balance,Rent,200.00,ILS,100.00,100.00,-200.00`),
          `2026-03-31,Total balance, , ,ILS,${months.length * 100}.00,${months.length * 100}.00,-${months.length * 200}.00`,
        ].join("\n"),
        me: "Dana Test", group: "Flat", startDate: null, categories: [], rates: [],
      }, NOW);
    load3(["01", "02"]);
    const [february] = itemsByDate(db);
    expect(february).toMatchObject({ money: -10_000, share: 0, owed: 10_000, alike: 2, moneyBack: false, payment: null });
    expect(spending(db)).toBe(600_000);

    const { before } = setSharedBack(db, february?.id as number, rent, true);
    expect(open(db)).toEqual([]);
    expect(spending(db)).toBe(580_000);
    restoreSharedMatches(db, before);
    expect(spending(db)).toBe(600_000);
    setSharedBack(db, february?.id as number, rent, true);

    // March answers itself: 6,000 less three times 100 is 1,900 a month.
    expect(load3(["01", "02", "03"])).toMatchObject({ added: 1, toMatch: 0 });
    expect(spending(db)).toBe(3 * 190_000);
    expect(income(db)).toBe(0);
    const rows = listTransactions(db, { search: "Rent balance" });
    expect(rows.map((r) => [r.amount, r.flow, r.categoryId])).toEqual(Array(3).fill([10_000, "refund", rent]));
    expect(periodSummary(db, YEAR).byCategory.find((c) => c.categoryId === rent)?.amount).toBe(570_000);

    // One put back waits alone, and a later settle-up of the debt still counts as nothing.
    setSharedOwn(db, february?.id as number, false);
    expect(open(db)).toEqual(["Rent balance"]);
    expect(spending(db)).toBe(580_000);
  });

  it("one answer is for one expense, unless the user says every one of that name", () => {
    const db = dbWith();
    const rent = makeRent(db);
    const months = (n: number) => load(db, Array.from({ length: n }, (_, i) => line(`2026-02-0${i + 1}`, "Rent balance", 100, 100)));
    months(2);
    const first = itemsByDate(db)[1]?.id as number;
    setSharedBack(db, first, rent, false);
    expect(open(db)).toHaveLength(1);
    months(3);
    expect(open(db)).toHaveLength(2);

    const second = sharedItems(db).find((i) => i.state === "open")?.id as number;
    const { before } = setSharedBack(db, second, rent, true);
    expect(open(db)).toEqual([]);
    months(4);
    expect(open(db)).toEqual([]);
    expect(sharedItems(db).every((i) => i.backRule)).toBe(true);

    // Ending it leaves what is answered, and the next one asks.
    endBackRule(db, first);
    months(5);
    expect(open(db)).toHaveLength(1);
    // Undo of the answer takes the rule with it.
    restoreSharedMatches(db, before);
    expect(sharedItems(db).some((i) => i.backRule)).toBe(false);
  });

  it("the payment is in CoinLeak but not found, or is several: what the others owe is taken off", () => {
    const db = dbWith(pay("2026-01-28", -50_000, "TAPS"), pay("2026-01-30", -40_000, "WIRES"));
    load(db, [line("2026-02-01", "Plumber and wires", 900, 600), line("2026-02-02", "Pizza", 200, -100)]);
    const [home, plumber] = [makeRent(db), idOf(db, "Plumber and wires")];
    expect(spending(db)).toBe(90_000 + 10_000);
    const { before } = setSharedBack(db, plumber, home, false);
    expect(find(db, "Plumber and wires")).toMatchObject({ amount: 60_000, flow: "refund", categoryId: home });
    expect(spending(db)).toBe(30_000 + 10_000);
    expect(income(db)).toBe(0);
    restoreSharedMatches(db, before);
    // Paid in cash instead: nothing was counted, so only the share is added.
    setSharedOwn(db, plumber, true);
    expect(find(db, "Plumber and wires")).toMatchObject({ amount: -30_000, flow: "spending" });
    expect(() => setSharedBack(db, idOf(db, "Pizza"), home, false)).toThrow();
    setSharedOwn(db, plumber, false);
    expect(() => setSharedBack(db, plumber, categoryId(db, "Salary"), false)).toThrow();
  });

  it("both answers use the expense's category: Splitwise's own to start with, or what the user set", () => {
    const db = dbWith();
    load(db, [line("2026-02-01", "Pizza", 90, 60), line("2026-02-02", "Sushi", 90, 60), line("2026-02-03", "Soup", 90, 60)]);
    const [food, home] = [categoryId(db, "Food"), categoryId(db, "Home & Bills")];
    const [pizza, sushi, soup] = ["Pizza", "Sushi", "Soup"].map((d) => idOf(db, d)) as [number, number, number];
    const name = sharedItems(db)[0]?.category as string;
    const of = (id: number) => sharedItems(db).find((i) => i.id === id);

    // One set by hand stays when the rest of its Splitwise category is sorted at once.
    updateTransactions(db, [soup], { categoryId: home });
    const { before } = setSharedCategoryFor(db, name, food);
    expect(of(pizza)).toMatchObject({ categoryId: food, categorySource: null, categoryForAll: food });
    expect(of(soup)).toMatchObject({ categoryId: home, categorySource: "user" });

    setSharedOwn(db, pizza, true);
    setSharedBack(db, sushi, food, false);
    expect(find(db, "Pizza")).toMatchObject({ amount: -3_000, categoryId: food });
    expect(find(db, "Sushi")).toMatchObject({ amount: 6_000, flow: "refund", categoryId: food });

    // Undo of an answer gives the category back too.
    const undo = setSharedBack(db, soup, food, false);
    restoreSharedMatches(db, undo.before);
    expect(of(soup)).toMatchObject({ state: "open", categoryId: home });
    // The choice for all can be undone; what the user answered stays.
    setSharedCategoryFor(db, name, before);
    expect(of(pizza)).toMatchObject({ categoryId: food, categoryForAll: before });
    expect(() => setSharedCategoryFor(db, "No such", food)).toThrow();
    expect(() => setSharedCategoryFor(db, name, categoryId(db, "Salary"))).toThrow();
  });

  it("does not wait for an answer about what is older than the card history", () => {
    const db = dbWith();
    const lines = [line("2026-01-10", "Before the card", 90, 60), line("2026-02-10", "After", 90, 60), line("2026-01-05", "Found", 77, 50)];
    add(db, pay("2026-01-05", -7_700, "SHOP"));
    ingest(db, [card("4321", [pay("2026-02-01", -500, "CARD"), pay("2025-06-01", -500, "PLAN", { installment: { number: 9, total: 12 } })])], { now: NOW, judgePending: false });
    expect(load(db, lines)).toMatchObject({ toMatch: 2 });
    const from = () => Object.fromEntries(sharedItems(db).map((i) => [i.description, i.historyFrom]));
    expect(from()).toEqual({ "Before the card": "2026-02-01", After: null, Found: null });
    expect(state(db, "Before the card")).toBe("open");
    // The history reaches further back after another sync.
    ingest(db, [card("4321", [pay("2026-01-02", -500, "OLDER")])], { now: NOW, judgePending: false });
    expect(from()["Before the card"]).toBeNull();
    expect(listSharedGroups(db)[0]).toMatchObject({ toMatch: 3 });
  });

  it("matches all or none, and refuses rows that cannot be a pair", () => {
    const db = dbWith(pay("2026-02-01", -60_000, "RESTAURANT"), pay("2026-02-02", -3_000, "Z"), pay("2026-02-02", 3_000, "IN"));
    load(db, [line("2026-02-05", "Pizza", 200, -100), line("2026-02-06", "Lunch", 50, 25), line("2026-02-07", "Tea", 30, 15)]);
    const [pizza, lunch, tea, z] = ["Pizza", "Lunch", "Tea", "Z"].map((d) => idOf(db, d)) as [number, number, number, number];
    expect(() => sharedCandidates(db, pizza)).toThrow();
    expect(() => sharedCandidates(db, z)).toThrow();
    for (const bankId of [pizza, 9_999, idOf(db, "IN"), z]) {
      expect(() => matchShared(db, [{ id: lunch, bankId: z }, { id: tea, bankId }]), String(bankId)).toThrow();
    }
    expect(() => matchShared(db, [])).toThrow();
    expect(open(db)).toEqual(["Tea", "Lunch"]);
  });
});

describe("the arithmetic", () => {
  it("never counts more than was paid, or money in", () => {
    const e = { kind: "expense", currency: "ILS", net: 400, paid: 600 } as const;
    const paid = (amount: number) => ({ amount, originalAmount: null, originalCurrency: null });
    expect(countedOf(e, paid(-600))).toBe(-200);
    expect(countedOf({ ...e, net: 600 }, paid(-600))).toBe(0);
    expect(countedOf({ ...e, paid: null }, paid(-300))).toBe(0);
    expect(countedOf({ ...e, paid: null, currency: "CHF" }, paid(-300))).toBeNull();
  });

  it("rounds the same way for money in and out", () => {
    expect(toShekels(105, 42_123)).toBe(442);
    expect(toShekels(-105, 42_123)).toBe(-442);
    expect(toShekels(-1, 5_000)).toBe(-1);
    expect(toShekels(0, 42_000)).toBe(0);
    expect(toShekels(-500, null)).toBe(0);
  });
});
