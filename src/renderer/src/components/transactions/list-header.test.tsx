// Spec 62: what each column's filter holds, the header staying over an empty
// list, and the header as one Tab stop. Static markup only: opening, Enter
// and Esc are the popover's own and were checked in the real window.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { Account, Category } from "@shared/types";
import { indexCategories } from "@/lib/categories";
import { MonthProvider } from "@/lib/month-context";
import { nextIndex } from "@/lib/roving";
import { TransactionsPage } from "@/pages/transactions-page";
import { AccountFilter, AmountFilter, CategoryFilter, DateFilter, DescriptionFilter } from "./column-filters";
import { HEADER_BUTTONS, ListHeader } from "./list-header";
import { readView } from "./list-view";

// The page is rendered with a list that has no rows, so only its data and frame are stood in for.
vi.mock("@/lib/hooks", async (original) => ({
  ...(await original<typeof import("@/lib/hooks")>()),
  useAccounts: () => ({ data: [] }),
  useCashWallet: () => ({ data: undefined }),
  useCategories: () => ({ data: [] }),
  useFirstRun: () => false,
  useTransactions: () => ({ data: { rows: [], days: [] }, isError: false, isPlaceholderData: false, isFetching: false }),
}));
vi.mock("@/components/layout/page", () => ({ Page: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/review-actions", async (original) => ({
  ...(await original<typeof import("@/lib/review-actions")>()),
  useKept: () => new Set<number>(),
}));
vi.mock("@/components/rules/rule-editor-provider", () => ({ useRuleEditor: () => ({ openEditor: () => undefined }) }));

const view = (query: string) => readView(new URLSearchParams(query));
const nothing = () => undefined;
const html = (node: React.ReactElement) => renderToStaticMarkup(node);

const category = (id: number, name: string): Category => ({
  id,
  parentId: null,
  name,
  kind: "expense",
  emoji: null,
  color: null,
  archived: false,
  rowCount: 0,
  ruleCount: 0,
});
const index = indexCategories([category(1, "Food"), category(2, "Shopping")]);
const accounts: Account[] = [
  { id: 7, provider: "visaCal", kind: "card", accountNumber: "4321", name: "My card", cardMode: "credit", lastSyncedAt: null },
];
const accountProps = { view: view("account=7&paid=bit"), onChange: nothing, accounts, walletId: 9, groupNames: new Map([[12, "Our flat"]]) };
const range = { from: "2026-11-01", to: "2026-11-30" };

/** The names of the tick boxes in some markup, and whether each is ticked. */
const boxes = (markup: string) =>
  [...markup.matchAll(/role="checkbox" aria-checked="(true|false)"[^>]*>(.*?)<\/button>/g)].map(
    ([, on, inside]) => `${on === "true" ? "x " : ""}${(inside ?? "").replace(/<[^>]*>/g, "")}`,
  );
/** How many buttons of some markup Tab stops on. */
const tabStops = (markup: string) => (markup.match(/<button[^>]*tabindex="0"/g) ?? []).length;

const header = (query: string, search = "") => (
  <ListHeader
    view={view(query)}
    onChange={nothing}
    open={null}
    onOpenChange={nothing}
    search={search}
    onSearch={nothing}
    index={index}
    accounts={accounts}
    walletId={9}
    range={range}
  />
);

describe("each column's filter holds its choices", () => {
  it("Date: the days from and to", () => {
    const markup = html(<DateFilter view={view("day_from=2026-11-05")} range={range} onApply={nothing} />);
    expect(markup).toContain('aria-label="From"');
    expect(markup).toContain('value="05-11-2026"');
    expect(markup).toContain('aria-label="To"');
    expect(markup).toContain("Apply");
  });

  it("Description: the search box, Pending and Needs review, and the account choices below lg", () => {
    const markup = html(<DescriptionFilter {...accountProps} search="cafe" onSearch={nothing} onDone={nothing} />);
    expect(markup).toContain('value="cafe"');
    expect(boxes(markup).slice(0, 2)).toEqual(["Pending", "Needs review"]);
    expect(boxes(markup)).toContain("x My card");
    // The account and Paid with lists are only for windows without the column.
    expect(markup).toMatch(/class="[^"]*lg:hidden"><div class="pb-1">.*Finance account.*Paid with/);
  });

  it("Category: Uncategorized and the tree", () => {
    const markup = html(<CategoryFilter value={view("category=2").categories} onChange={nothing} index={index} />);
    expect(boxes(markup)).toEqual(["Uncategorized", "Food", "x Shopping"]);
    expect(tabStops(markup)).toBe(1);
  });

  it("Account: money accounts, Cash and Paid with, each list one Tab stop", () => {
    const markup = html(<AccountFilter {...accountProps} />);
    expect(boxes(markup)).toEqual([
      "x My card",
      "Our flat",
      "Cash",
      "Cash",
      "x Bit",
      "PayBox",
      "Card",
      "Bank transfer",
      "Standing order",
      "Other",
      "Not set",
    ]);
    expect(tabStops(markup)).toBe(2);
  });

  it("Amount: the kinds, and From and To in shekels", () => {
    const markup = html(<AmountFilter view={view("flow=income&min=5000&max=20050")} onChange={nothing} onApply={nothing} />);
    expect(boxes(markup)).toEqual(["Spending", "x Income", "Savings", "Ignored", "Card bills"]);
    expect(markup).toContain("₪");
    expect([...markup.matchAll(/inputMode="decimal"[^>]*value="([^"]*)"/g)].map((m) => m[1])).toEqual(["50", "200.50"]);
  });
});

describe("the header row", () => {
  it("has a funnel per column, marked on the filtered ones", () => {
    const markup = html(header("category=2&min=100"));
    const funnels = [...markup.matchAll(/<button[^>]*data-filter="(\w+)"[^>]*>/g)].map(
      (m) => `${m[1]}${m[0].includes("data-on") ? " on" : ""}`,
    );
    expect(funnels).toEqual(["date", "name", "category on", "account", "amount on"]);
    expect(markup).toContain("Filter by category");
    expect(markup).toContain("Account");
  });

  it("is one Tab stop, with its buttons in the order the arrows move", () => {
    const markup = html(header(""));
    const buttons = markup.match(/<button[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(HEADER_BUTTONS.length);
    expect(tabStops(markup)).toBe(1);
    // Enter and Space: every funnel is a real button that says it opens a dialog.
    expect(buttons.filter((b) => b.includes('aria-haspopup="dialog"') && b.includes('type="button"'))).toHaveLength(5);

    const count = HEADER_BUTTONS.length;
    const move = (key: string, from: number) => HEADER_BUTTONS[nextIndex(key, from, count, count) ?? from];
    expect(move("ArrowRight", 0)).toBe("filter-date");
    expect(move("ArrowLeft", 1)).toBe("sort-date");
    expect(move("ArrowLeft", 0)).toBe("sort-date");
    expect(move("End", 0)).toBe("filter-amount");
    // Below lg the account funnel is hidden, and the arrows pass over it.
    const hidden = (i: number) => HEADER_BUTTONS[i] === "filter-account";
    const afterCategory = HEADER_BUTTONS.indexOf("filter-category");
    expect(HEADER_BUTTONS[nextIndex("ArrowRight", afterCategory, count, count, hidden) ?? 0]).toBe("sort-amount");
  });

  it("stays over an empty list, above Nothing matches", () => {
    const markup = html(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/transactions?category=1"]}>
          <MonthProvider>
            <TransactionsPage />
          </MonthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const at = (text: string) => markup.indexOf(text);
    expect(at('role="toolbar"')).toBeGreaterThan(-1);
    expect(at("Nothing matches")).toBeGreaterThan(at('data-filter="amount"'));
  });
});
