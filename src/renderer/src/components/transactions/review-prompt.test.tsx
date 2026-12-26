// Spec 61: the card bill strip with one card and with several (the list and
// its Tab order), and the reason it shows. Arrow keys are tested in roving.test.ts.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Account, CardBillReason, TransactionRow } from "@shared/types";
import { queryKey } from "@/lib/query-keys";
import { CardBillPrompt, CardList } from "./review-prompt";

const card = (id: number, accountNumber: string, provider: Account["provider"] = "visaCal"): Account => ({
  id,
  provider,
  kind: "card",
  accountNumber,
  name: null,
  cardMode: "credit",
  lastSyncedAt: null,
});

const accounts = [card(1, "1111"), card(2, "2222"), card(3, "3333", "max")];

const flagged = (candidates: number[], reason: CardBillReason): TransactionRow => ({
  id: 7,
  accountId: 9,
  date: "2026-11-04",
  processedDate: "2026-11-04",
  amount: -9999, counted: -9999,
  originalAmount: null,
  originalCurrency: null,
  description: "כאל חיוב",
  memo: null,
  status: "completed",
  originalDate: null,
  dropped: false,
  installment: null,
  categoryId: null,
  categorySource: null,
  note: null,
  excluded: false,
  flow: "spending",
  flags: ["possible_card_bill"],
  ruleId: null,
  cardCandidates: candidates,
  cardBillReason: reason,
});

function strip(row: TransactionRow, paysCard?: Account): { text: string; html: string } {
  const client = new QueryClient();
  client.setQueryData(queryKey("accounts:list"), accounts);
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <CardBillPrompt row={row} paysCard={paysCard} busy={false} onAnswer={() => undefined} />
    </QueryClientProvider>,
  );
  return { html, text: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() };
}

describe("card bill strip", () => {
  it("with one card, names it and offers both answers with no list", () => {
    const { text, html } = strip(flagged([1], { code: "same_amount_far", accountId: 1, days: 9 }), accounts[0]);
    expect(text).toBe(
      "Is this a card bill for Cal ··1111? A Cal ··1111 charge of the same amount is 9 days away. This pays a card I track This is spending",
    );
    expect(html).not.toContain("aria-haspopup");
  });

  it("with several cards of one company, names the company and asks which card", () => {
    const { text, html } = strip(flagged([2, 1], { code: "no_purchase" }));
    expect(text).toContain("Is this a Cal card bill? No synced card has a charge like this.");
    expect(html).toMatch(/aria-haspopup="dialog"[^>]*>This pays a card I track</);
  });

  it("with cards of several companies, names none", () => {
    expect(strip(flagged([1, 3], { code: "no_purchase" })).text).toContain("Is this a card bill? No synced card");
  });

  it("with no card it can be for, says so and offers no list", () => {
    const { text, html } = strip(flagged([], { code: "no_card" }));
    expect(text).toContain("No synced card fits this line.");
    expect(html).not.toContain("aria-haspopup");
  });

  it("lists the cards nearest first as one Tab stop", () => {
    const html = renderToStaticMarkup(<CardList cards={[accounts[1] as Account, accounts[0] as Account]} onPick={() => undefined} />);
    expect([...html.matchAll(/tabindex="(-?\d)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]])).toEqual([
      ["0", "Cal ··2222"],
      ["-1", "Cal ··1111"],
    ]);
  });
});
