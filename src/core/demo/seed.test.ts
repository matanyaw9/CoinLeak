// The Demo seeder: deterministic, sums that add up through the real core,
// and the rules, categories and review cases the screens need.

import { describe, expect, it } from "vitest";
import type { TransactionRow } from "@shared/types";
import { openDatabase, type Db } from "../db";
import { balanceChecks, budgetPlan, budgetStatus, getCashWallet, listAccounts, listCategories, listTransactions, monthSummary } from "../ledger";
import { listSharedGroups } from "../import";
import { listRules } from "../rules";
import { seedDemo } from "./seed";

const TODAY = new Date("2026-11-07T10:00:00Z");

function seeded(): Db {
  const db = openDatabase(":memory:");
  seedDemo(db, TODAY);
  return db;
}

const visible = (rows: TransactionRow[]) => rows.map(({ id, description, amount, date, flow, categoryId, flags }) => ({
  id, description, amount, date, flow, categoryId, flags,
}));

describe("seedDemo", () => {
  it("has a Splitwise group: what others owe, shares, one paid with something else and one waiting for a rate (spec 65)", () => {
    const db = seeded();
    const [group] = listSharedGroups(db);
    expect(group?.currencies.map((c) => [c.currency, c.waiting])).toEqual([["ILS", 0], ["EUR", 1]]);
    const rows = listTransactions(db, { accountIds: [group?.accountId as number] });
    expect(rows.filter((r) => r.shared?.tracked && r.flow === "refund")).toHaveLength(3);
    expect(rows.filter((r) => r.shared?.tracked === false).map((r) => [r.amount, r.flow])).toEqual([[-4_000, "spending"]]);
    expect(rows.filter((r) => r.shared?.kind === "payment").map((r) => r.flow)).toEqual(["internal"]);
  });

  it("gives the same rows for the same date", () => {
    const a = listTransactions(seeded(), {});
    const b = listTransactions(seeded(), {});
    expect(a.length).toBeGreaterThan(200);
    expect(visible(a)).toEqual(visible(b));
  });

  it("covers about six months up to the given day", () => {
    const dates = listTransactions(seeded(), {}).map((r) => r.date).sort();
    expect(dates[0]?.slice(0, 7)).toBe("2026-06");
    expect(dates.at(-1)).toBe("2026-11-07");
  });

  it("a month's Home summary adds up from its rows", () => {
    const db = seeded();
    const month = "2026-10";
    const rows = listTransactions(db, { from: "2026-10-01", to: "2026-10-31" });
    const sum = (flows: string[]) => rows.filter((r) => flows.includes(r.flow)).reduce((t, r) => t + r.amount, 0);
    const summary = monthSummary(db, month, { now: TODAY });
    expect(summary.income).toBe(sum(["income"]));
    expect(summary.spending).toBe(-sum(["spending", "refund"]));
    expect(summary.transfers).toBe(-sum(["transfer"]));
    expect(summary.income).toBeGreaterThan(0);
    expect(summary.spending).toBeGreaterThan(0);
    expect(summary.transfers).toBeGreaterThan(0);
    expect(summary.byCategory.reduce((t, c) => t + c.amount, 0)).toBe(summary.spending);
  });

  it("has rules, a new category, and rows of every kind", () => {
    const db = seeded();
    const rules = listRules(db);
    expect(rules.length).toBeGreaterThan(10);
    expect(rules.some((r) => !r.enabled)).toBe(true);
    expect(listCategories(db).some((c) => c.name === "Home Rent")).toBe(true);

    const rows = [...listTransactions(db, {}), ...listTransactions(db, { flows: ["trashed"] })];
    const flows = new Set(rows.map((r) => r.flow));
    for (const f of ["spending", "income", "refund", "internal", "excluded", "gone", "trashed", "transfer"]) {
      expect(flows, f).toContain(f);
    }
    expect(rows.some((r) => r.categorySource === "rule")).toBe(true);
    expect(rows.some((r) => r.categorySource === "user")).toBe(true);
    expect(rows.some((r) => r.flags.includes("uncategorized"))).toBe(true);
    expect(rows.some((r) => r.flags.includes("possible_card_bill"))).toBe(true);
    expect(rows.some((r) => r.status === "pending")).toBe(true);
    const calBills = rows.filter((r) => r.description.startsWith("כאל חיוב"));
    expect(calBills.length).toBeGreaterThan(5);
    expect(calBills.every((r) => r.flow === "internal")).toBe(true);
    expect(listAccounts(db).filter((a) => a.syncEnabled === false)).toHaveLength(1);
  });

  it("has rows on level 3 categories, and rows left on their level 2 parent (spec 34)", () => {
    const db = seeded();
    const cats = listCategories(db);
    const id = (name: string) => cats.find((c) => c.name === name)?.id;
    const count = (name: string) => listTransactions(db, {}).filter((r) => r.categoryId === id(name)).length;
    for (const name of ["Weekly shop", "Top-up", "Bus", "Groceries"]) expect(count(name), name).toBeGreaterThan(0);
  });

  it("spends in most of the owner's expense groups and leaves rows uncategorized (spec 50)", () => {
    const db = seeded();
    const cats = listCategories(db);
    const groups = cats.filter((c) => c.parentId === null && c.kind === "expense");
    const rootOf = (id: number | null): number | null => {
      const c = cats.find((x) => x.id === id);
      return c ? (c.parentId === null ? c.id : rootOf(c.parentId)) : null;
    };
    const used = new Set(listTransactions(db, {}).filter((r) => r.flow === "spending").map((r) => rootOf(r.categoryId)));
    expect(groups.filter((g) => used.has(g.id)).length).toBeGreaterThanOrEqual(8);
    expect(listTransactions(db, {}).filter((r) => r.flags.includes("uncategorized")).length).toBeGreaterThan(0);
  });

  it("has one bank account whose balance adds up and one with a small gap (spec 24)", () => {
    const db = seeded();
    const checks = balanceChecks(db).filter((c) => c.status !== "unknown");
    expect(checks.map(({ status, gap, window }) => ({ status, gap, window }))).toEqual([
      { status: "matches", gap: 0, window: { from: "2026-11-03", to: "2026-11-07" } },
      { status: "gap", gap: -12_000, window: { from: "2026-11-03", to: "2026-11-07" } },
    ]);
    expect(checks.every((c) => c.rowCount > 0)).toBe(true);
  });

  it("has a cash wallet fed by an ATM withdrawal (spec 20)", () => {
    const db = seeded();
    const wallet = getCashWallet(db);
    expect(wallet?.rowCount).toBe(5);
    const rows = listTransactions(db, { from: "2026-10-25" });
    const cash = rows.filter((r) => r.source === "manual");
    expect(cash.some((r) => r.flow === "income" && r.categoryId === null)).toBe(true);
    expect(cash.some((r) => r.note !== null)).toBe(true);
    const atm = rows.find((r) => r.date === "2026-11-01" && r.description === "משיכת מזומן" && r.amount === -30000);
    expect(atm).toMatchObject({ flow: "internal", movedToCash: true });
  });

  it("has a Bit payment this month counted as a refund for restaurants", () => {
    for (const today of [TODAY, new Date("2026-12-01T10:00:00Z")]) {
      const db = openDatabase(":memory:");
      seedDemo(db, today);
      const month = today.toISOString().slice(0, 7);
      const restaurants = listCategories(db).find((c) => c.name === "Restaurants")?.id;
      const refunds = listTransactions(db, {}).filter((r) => r.flow === "refund" && r.categoryId === restaurants);
      expect(refunds).toHaveLength(1);
      expect(refunds[0]).toMatchObject({ amount: 12000, categorySource: "user" });
      expect(refunds[0]?.date.slice(0, 7)).toBe(month);
    }
  });

  it("has budgets this month: one over, one near, one well under (spec 27)", () => {
    for (const today of [TODAY, new Date("2026-11-28T10:00:00Z"), new Date("2026-12-03T10:00:00Z")]) {
      const db = openDatabase(":memory:");
      seedDemo(db, today);
      const day = today.toISOString().slice(0, 10);
      const { lines } = budgetStatus(db, { month: day.slice(0, 7), today: day });
      const shares = lines.map((l) => l.spentMonth / l.monthlyBudget);
      expect(shares.some((x) => x > 1)).toBe(true);
      expect(shares.some((x) => x >= 0.8 && x <= 1)).toBe(true);
      expect(shares.some((x) => x < 0.5)).toBe(true);
    }
  }, 30_000);

  it("has a total and nested budgets that keep the rules (spec 37)", () => {
    for (const today of [TODAY, new Date("2026-11-25T10:00:00Z"), new Date("2026-12-03T10:00:00Z")]) {
      const db = openDatabase(":memory:");
      seedDemo(db, today);
      const day = today.toISOString().slice(0, 10);
      const plan = budgetPlan(db, { month: day.slice(0, 7), today: day });
      expect(plan.total).not.toBeNull();
      expect(plan.split).toBeLessThanOrEqual(plan.total as number);
      expect(plan.split).toBeGreaterThanOrEqual((plan.total as number) * 0.75);
      const budgeted = plan.lines.filter((l) => l.budget !== null);
      // A group with budgets inside it, and at least four budgets in all.
      expect(budgeted.some((l) => l.depth === 1 && l.inside > 0)).toBe(true);
      expect(budgeted.length).toBeGreaterThanOrEqual(4);
      for (const l of budgeted) {
        expect(l.budget).toBeGreaterThanOrEqual(l.inside);
        if (l.room !== null) expect(l.budget).toBeLessThanOrEqual(l.room);
      }
    }
  }, 30_000);
});
