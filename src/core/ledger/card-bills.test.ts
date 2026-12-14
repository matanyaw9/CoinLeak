import { describe, expect, it } from "vitest";
import type { Db } from "../db";
import {
  NOW,
  accountId,
  bank,
  card,
  categoryId,
  charge,
  idOf,
  idsOf,
  newDb,
  snapshot,
  stored,
  txn,
} from "../testing/ledger";
import { getCardBillMatcherVersion } from "../settings";
import {
  CARD_BILL_MATCHER_VERSION,
  recomputeCardBills,
  restoreInternal,
  setCardBillByUser,
  setCardMode,
  setInternalByUser,
  upgradeCardBills,
} from "./card-bills";
import { addManualTransaction } from "./cash";
import { restoreExclusions } from "./exclusions";
import { ingest } from "./ingest";
import { updateTransactions } from "./edits";
import { listTransactions, monthSummary } from "./queries";
import { deleteForGood, restoreTransactions, trashTransactions } from "./trash";

const line = (date: string, amount: number, description: string) => txn({ date, amount, description });
const BILL_4321 = "חיוב לכרטיס ויזה 4321";
const BILL_8765 = "חיוב לכרטיס ויזה 8765";
const NUMBERLESS = "חיוב לכרטיס ויזה";
const NUMBERLESS_2 = "ויזה חיוב חודשי";

// A credit card cycle billed on 2026-03-10: three purchases, one bank line.
const cycle = () => [
  charge("2026-02-11", -10000, "סופר הדר", "2026-03-10"),
  charge("2026-02-20", -2550, "קפה הפינה", "2026-03-10"),
  charge("2026-03-01", -7450, "חנות ספרים", "2026-03-10"),
];

function row(db: Db, id: number) {
  const found = listTransactions(db).find((t) => t.id === id);
  if (!found) throw new Error(`row ${id} not listed`);
  return found;
}

function debitCard(db: Db, last4: string): void {
  ingest(db, [card(last4, [])], { now: NOW });
  setCardMode(db, accountId(db, "visaCal", last4), "debit");
}

describe("credit style", () => {
  it("matches one bank line to the sum of the card's rows with that processed date", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -20000, BILL_4321)])], { now: NOW });

    const bill = idOf(db, BILL_4321);
    expect(row(db, bill)).toMatchObject({ flow: "internal", flags: [] });
    expect(stored(db, bill)).toMatchObject({
      internal: 1,
      possible_card_bill: 0,
      card_bill_account_id: accountId(db, "visaCal", "4321"),
      card_bill_style: "credit",
      card_bill_date: "2026-03-10",
      card_bill_txn_id: null,
    });
    for (const id of [...idsOf(db, "סופר הדר"), ...idsOf(db, "קפה הפינה"), ...idsOf(db, "חנות ספרים")]) {
      expect(row(db, id).flow).toBe("spending");
    }
  });

  it("counts the money once: the card rows, not the bill", () => {
    const db = newDb();
    const rows = [
      charge("2026-03-02", -10000, "סופר הדר", "2026-03-10"),
      charge("2026-03-03", -5000, "קפה הפינה", "2026-03-10"),
    ];
    ingest(db, [card("4321", rows)], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -15000, BILL_4321)])], { now: NOW });
    expect(monthSummary(db, "2026-03").spending).toBe(15000);
  });

  it("matches a numberless Cal line by amount and date", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-11", -20000, "כ.א.ל חיוב")])], { now: NOW });
    expect(row(db, idOf(db, "כ.א.ל חיוב")).flow).toBe("internal");
  });

  it("does not match a numberless line that names another card company", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -20000, "ישראכרט")])], { now: NOW });
    expect(row(db, idOf(db, "ישראכרט"))).toMatchObject({ flow: "spending", flags: expect.arrayContaining(["possible_card_bill"]) });
  });

  it("prefers the line that names the card over a numberless one", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-09", -20000, "תשלום אשראי"), line("2026-03-12", -20000, BILL_4321)])], {
      now: NOW,
    });
    expect(row(db, idOf(db, BILL_4321)).flow).toBe("internal");
    expect(row(db, idOf(db, "תשלום אשראי"))).toMatchObject({ flow: "spending", flags: expect.arrayContaining(["possible_card_bill"]) });
  });
});

describe("debit style", () => {
  it("matches each bank line 1:1 to one card purchase", () => {
    const db = newDb();
    debitCard(db, "8765");
    ingest(
      db,
      [
        card("8765", [
          charge("2026-03-03", -4500, "מאפייה", "2026-03-04"),
          charge("2026-03-03", -12000, "תחנת דלק", "2026-03-05"),
        ]),
      ],
      { now: NOW },
    );
    ingest(db, [bank([line("2026-03-05", -4500, BILL_8765), line("2026-03-06", -12000, BILL_8765)])], { now: NOW });

    const [small, big] = idsOf(db, BILL_8765) as [number, number];
    expect(stored(db, small)).toMatchObject({
      internal: 1,
      card_bill_style: "debit",
      card_bill_txn_id: idOf(db, "מאפייה"),
      card_bill_date: null,
    });
    expect(stored(db, big)).toMatchObject({ internal: 1, card_bill_txn_id: idOf(db, "תחנת דלק") });
  });

  it("pairs two identical purchases with two identical bank lines, one each", () => {
    const db = newDb();
    debitCard(db, "8765");
    const coffee = charge("2026-03-03", -1800, "קפה השכונה", "2026-03-04");
    ingest(db, [card("8765", [coffee, coffee])], { now: NOW });
    ingest(db, [bank([line("2026-03-04", -1800, BILL_8765), line("2026-03-04", -1800, BILL_8765)])], { now: NOW });
    const paid = idsOf(db, BILL_8765).map((id) => stored(db, id).card_bill_txn_id);
    expect(new Set(paid)).toEqual(new Set(idsOf(db, "קפה השכונה")));
  });

  it("falls back to the purchase date while a debit purchase is still pending", () => {
    const db = newDb();
    debitCard(db, "8765");
    ingest(db, [card("8765", [txn({ date: "2026-03-20", amount: -3000, description: "מכולת", status: "pending" })])], {
      now: NOW,
    });
    ingest(db, [bank([line("2026-03-21", -3000, "חיוב זמני למפתח מזומן")])], { now: NOW });
    expect(row(db, idOf(db, "חיוב זמני למפתח מזומן")).flow).toBe("internal");
  });

  it("a credit card still matches single purchases 1:1 when no cycle fits", () => {
    const db = newDb();
    const coffee = charge("2026-03-03", -1800, "קפה השכונה", "2026-03-04");
    ingest(db, [card("4321", [coffee, coffee])], { now: NOW });
    ingest(db, [bank([line("2026-03-04", -1800, BILL_4321), line("2026-03-04", -1800, BILL_4321)])], { now: NOW });
    expect(idsOf(db, BILL_4321).map((id) => row(db, id).flow)).toEqual(["internal", "internal"]);
  });
});

describe("untracked and unmatched card bills", () => {
  it("an untracked card bill stays spending and is flagged", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -30000, "חיוב לכרטיס ויזה 5555")])], { now: NOW });
    const id = idOf(db, "חיוב לכרטיס ויזה 5555");
    expect(row(db, id)).toMatchObject({ flow: "spending", flags: ["uncategorized", "possible_card_bill"] });
    expect(monthSummary(db, "2026-03").spending).toBe(30000 + 7450);
  });

  it("with no cards tracked at all, every card bill is flagged spending", () => {
    const db = newDb();
    ingest(db, [bank([line("2026-03-10", -20000, BILL_4321), line("2026-03-11", -500, "כ.א.ל חיוב")])], { now: NOW });
    for (const t of listTransactions(db)) expect(t).toMatchObject({ flow: "spending", flags: expect.arrayContaining(["possible_card_bill"]) });
  });

  it("amounts off by one agora do not match", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    debitCard(db, "8765");
    ingest(db, [card("8765", [charge("2026-03-03", -4500, "מאפייה", "2026-03-04")])], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -20001, NUMBERLESS), line("2026-03-04", -4499, NUMBERLESS_2)])], { now: NOW });
    for (const description of [NUMBERLESS, NUMBERLESS_2]) {
      expect(row(db, idOf(db, description))).toMatchObject({ flow: "spending", flags: expect.arrayContaining(["possible_card_bill"]) });
    }
  });

  it("matches within 3 days of the processed date, not 4", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-14", -20000, NUMBERLESS)])], { now: NOW });
    expect(row(db, idOf(db, NUMBERLESS)).flow).toBe("spending");
    ingest(db, [bank([line("2026-03-13", -20000, NUMBERLESS)])], { now: NOW });
    expect(idsOf(db, NUMBERLESS).map((id) => row(db, id).flow)).toEqual(["spending", "internal"]);
  });

  it("ordinary bank lines are never matched or flagged, even with a fitting amount", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -20000, "העברה למיכאל")])], { now: NOW });
    expect(row(db, idOf(db, "העברה למיכאל"))).toMatchObject({ flow: "spending", flags: ["uncategorized"] });
  });

  it("a card synced later turns its flagged bills internal", () => {
    const db = newDb();
    ingest(db, [bank([line("2026-03-10", -20000, BILL_4321)])], { now: NOW });
    expect(row(db, idOf(db, BILL_4321)).flags).toContain("possible_card_bill");
    ingest(db, [card("4321", cycle())], { now: NOW });
    expect(row(db, idOf(db, BILL_4321))).toMatchObject({ flow: "internal", flags: [] });
  });
});

describe("rerun and user decisions", () => {
  function mixedLedger(): Db {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    debitCard(db, "8765");
    ingest(db, [card("8765", [charge("2026-03-03", -4500, "מאפייה", "2026-03-04")])], { now: NOW });
    ingest(
      db,
      [
        bank([
          line("2026-03-10", -20000, BILL_4321),
          line("2026-03-04", -4500, BILL_8765),
          line("2026-03-15", -9900, "חיוב לכרטיס ויזה 5555"),
          line("2026-03-16", -100, "משכורת"),
        ]),
      ],
      { now: NOW },
    );
    return db;
  }

  it("rerun is idempotent", () => {
    const db = mixedLedger();
    const before = snapshot(db);
    expect(recomputeCardBills(db)).toEqual({ matched: 2, flagged: 1, changed: 0 });
    expect(recomputeCardBills(db).changed).toBe(0);
    expect(snapshot(db)).toEqual(before);
  });

  it("re-ingesting the same downloads changes nothing", () => {
    const db = mixedLedger();
    const before = snapshot(db);
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -20000, BILL_4321)])], { now: NOW });
    expect(snapshot(db)).toEqual(before);
  });

  it("never changes a bank line the user excluded", () => {
    const db = newDb();
    ingest(db, [bank([line("2026-03-10", -20000, BILL_4321)])], { now: NOW });
    const id = idOf(db, BILL_4321);
    updateTransactions(db, [id], { excluded: true });
    const before = stored(db, id);
    ingest(db, [card("4321", cycle())], { now: NOW });
    recomputeCardBills(db);
    expect(stored(db, id)).toEqual(before);
    expect(row(db, id)).toMatchObject({ flow: "excluded", flags: [] });
  });

  it("an excluded bank line keeps the card rows it already matched", () => {
    const db = mixedLedger();
    const id = idOf(db, BILL_4321);
    updateTransactions(db, [id], { excluded: true });
    ingest(db, [bank([line("2026-03-11", -20000, "כ.א.ל חיוב")])], { now: NOW });
    expect(stored(db, id)).toMatchObject({ internal: 1, card_bill_style: "credit" });
    expect(row(db, idOf(db, "כ.א.ל חיוב")).flags).toContain("possible_card_bill");
  });

  it("never changes a line the user re-flowed by hand, and can hand it back", () => {
    const db = mixedLedger();
    const id = idOf(db, BILL_4321);
    setInternalByUser(db, [id], false);
    expect(row(db, id)).toMatchObject({ flow: "spending", flags: ["uncategorized"] });
    ingest(db, [card("4321", cycle())], { now: NOW });
    recomputeCardBills(db);
    expect(stored(db, id)).toMatchObject({ internal: 0, internal_by_user: 1, possible_card_bill: 0 });

    const untracked = idOf(db, "חיוב לכרטיס ויזה 5555");
    setInternalByUser(db, [untracked], true);
    recomputeCardBills(db);
    expect(row(db, untracked)).toMatchObject({ flow: "internal", flags: [] });

    setInternalByUser(db, [id, untracked], null);
    expect(row(db, id).flow).toBe("internal");
    expect(row(db, untracked)).toMatchObject({ flow: "spending", flags: expect.arrayContaining(["possible_card_bill"]) });
  });

  it("a line the user took out frees its card rows for another line", () => {
    const db = mixedLedger();
    ingest(db, [bank([line("2026-03-11", -20000, "כ.א.ל חיוב")])], { now: NOW });
    expect(row(db, idOf(db, "כ.א.ל חיוב")).flow).toBe("spending");
    setInternalByUser(db, [idOf(db, BILL_4321)], false);
    expect(row(db, idOf(db, "כ.א.ל חיוב")).flow).toBe("internal");
  });

  it("a flagged bill the user categorized by hand leaves the review list but still counts", () => {
    const db = mixedLedger();
    const id = idOf(db, "חיוב לכרטיס ויזה 5555");
    updateTransactions(db, [id], { categoryId: categoryId(db, "Bills & Utilities") });
    expect(row(db, id)).toMatchObject({ flow: "spending", flags: [] });
  });

  it("switching the card mode rematches its bills", () => {
    const db = newDb();
    const coffee = charge("2026-03-03", -1800, "קפה השכונה", "2026-03-04");
    const bagel = charge("2026-03-03", -1200, "מאפייה", "2026-03-04");
    ingest(db, [card("8765", [coffee, bagel])], { now: NOW });
    ingest(db, [bank([line("2026-03-04", -3000, NUMBERLESS), line("2026-03-04", -1800, NUMBERLESS)])], { now: NOW });
    // credit first: the 3000 line takes the whole cycle, the 1800 line finds nothing left
    expect(idsOf(db, NUMBERLESS).map((id) => row(db, id).flow)).toEqual(["internal", "spending"]);
    setCardMode(db, accountId(db, "visaCal", "8765"), "debit");
    // debit first: the 1800 line takes the coffee, the 3000 line no longer fits
    expect(idsOf(db, NUMBERLESS).map((id) => row(db, id).flow)).toEqual(["spending", "internal"]);
  });

  it("rejects a card mode for a bank account or an unknown mode", () => {
    const db = mixedLedger();
    const bankId = (db.prepare("SELECT id FROM accounts WHERE kind = 'bank'").get() as { id: number }).id;
    expect(() => setCardMode(db, bankId, "debit")).toThrow("BAD_REQUEST");
    expect(() => setCardMode(db, accountId(db, "visaCal", "4321"), "weekly" as never)).toThrow("BAD_REQUEST");
  });
});

describe("trashed rows (spec 11)", () => {
  it("a trashed card row is not part of a cycle, and the bill goes back to flagged spending", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -20000, NUMBERLESS)])], { now: NOW });
    const bill = idOf(db, NUMBERLESS);
    expect(row(db, bill).flow).toBe("internal");

    trashTransactions(db, [idOf(db, "קפה הפינה")], NOW);
    expect(row(db, bill)).toMatchObject({ flow: "spending", flags: ["uncategorized", "possible_card_bill"] });

    restoreTransactions(db, [idOf(db, "קפה הפינה")], NOW);
    expect(row(db, bill).flow).toBe("internal");
  });

  it("a trashed bank line pays nothing: its card rows are free for another line", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -20000, BILL_4321)])], { now: NOW });
    const first = idOf(db, BILL_4321);
    trashTransactions(db, [first], NOW);
    ingest(db, [bank([line("2026-03-11", -20000, "כ.א.ל חיוב")])], { now: NOW });
    const second = idOf(db, "כ.א.ל חיוב");
    expect(row(db, second).flow).toBe("internal");
    expect(stored(db, first).trashed_at).toBe(NOW.toISOString());
    expect(listTransactions(db, { flows: ["trashed"] }).map((t) => t.id)).toEqual([first]);
  });

  it("matching never sets or clears trashed_at", () => {
    const db = newDb();
    ingest(db, [bank([line("2026-03-10", -20000, BILL_4321)])], { now: NOW });
    const bill = idOf(db, BILL_4321);
    trashTransactions(db, [bill], NOW);
    const before = stored(db, bill);
    ingest(db, [card("4321", cycle())], { now: NOW });
    recomputeCardBills(db);
    expect(stored(db, bill)).toEqual(before);
  });
});

// Spec 28: a line marked "This pays a card I track" and then undone is back
// to automatic: flagged again when no tracked card matches, so one click
// marks it again. A matched line stays internal.
describe("undoing 'This pays a card I track' (spec 28)", () => {
  const UNTRACKED = "מקס איט פיננסים";
  const AUTO = { internal: 0, internal_by_user: 0, possible_card_bill: 1 };

  function untrackedLine(): { db: Db; id: number } {
    const db = newDb();
    ingest(db, [bank([line("2026-03-01", -128460, UNTRACKED)])], { now: NOW });
    const id = idOf(db, UNTRACKED);
    expect(row(db, id).flags).toContain("possible_card_bill");
    return { db, id };
  }

  function markedLine(): { db: Db; id: number } {
    const { db, id } = untrackedLine();
    setInternalByUser(db, [id], true, NOW);
    expect(row(db, id)).toMatchObject({ flow: "internal", flags: [] });
    return { db, id };
  }

  function expectFlagged(db: Db, id: number): void {
    expect(stored(db, id)).toMatchObject(AUTO);
    expect(row(db, id).flow).toBe("spending");
    expect(row(db, id).flags).toContain("possible_card_bill");
  }

  it("the toast's Undo and 'Let CoinLeak decide' hand the line back to the matcher", () => {
    const { db, id } = markedLine();
    setInternalByUser(db, [id], null, NOW);
    expectFlagged(db, id);
  });

  it("Ignore, then Count again, hands a marked line back to the matcher", () => {
    const { db, id } = markedLine();
    updateTransactions(db, [id], { excluded: true }, NOW);
    expect(row(db, id).flow).toBe("excluded");
    updateTransactions(db, [id], { excluded: false }, NOW);
    expectFlagged(db, id);
  });

  it("Ignore on a flagged line, then its Undo, flags it again", () => {
    const { db, id } = untrackedLine();
    const { before } = updateTransactions(db, [id], { excluded: true }, NOW);
    restoreExclusions(db, before ?? [], NOW);
    expectFlagged(db, id);
  });

  it("Trash and Restore bring a flagged line back flagged, and a marked one back as it was", () => {
    const flaggedOne = untrackedLine();
    trashTransactions(flaggedOne.db, [flaggedOne.id], NOW);
    restoreTransactions(flaggedOne.db, [flaggedOne.id], NOW);
    expectFlagged(flaggedOne.db, flaggedOne.id);

    const { db, id } = markedLine();
    trashTransactions(db, [id], NOW);
    restoreTransactions(db, [id], NOW);
    expect(stored(db, id)).toMatchObject({ internal: 1, internal_by_user: 1 });
    setInternalByUser(db, [id], null, NOW);
    expectFlagged(db, id);
  });

  it("a matched line stays internal after each undo path", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -20000, BILL_4321)])], { now: NOW });
    const id = idOf(db, BILL_4321);
    const matched = { internal: 1, internal_by_user: 0, possible_card_bill: 0, card_bill_style: "credit" };

    setInternalByUser(db, [id], false, NOW);
    setInternalByUser(db, [id], null, NOW);
    expect(stored(db, id)).toMatchObject(matched);

    setInternalByUser(db, [id], true, NOW);
    updateTransactions(db, [id], { excluded: true }, NOW);
    updateTransactions(db, [id], { excluded: false }, NOW);
    expect(stored(db, id)).toMatchObject(matched);
  });

  it("'Count it' stays the user's word, through Ignore and Count again too", () => {
    const { db, id } = untrackedLine();
    setInternalByUser(db, [id], false, NOW);
    updateTransactions(db, [id], { excluded: true }, NOW);
    updateTransactions(db, [id], { excluded: false }, NOW);
    expect(stored(db, id)).toMatchObject({ internal: 0, internal_by_user: 1, possible_card_bill: 0 });
    expect(row(db, id).flags).not.toContain("possible_card_bill");
  });
});

// Spec 32 (F75): a bank line naming one synced card's last 4 digits is that
// card's bill, sums or not. Exact matches still run first and win.
describe("bills naming a synced card (spec 32)", () => {
  it("a numbered line that does not equal the card's charges is internal for that card", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-12", -21500, BILL_4321)])], { now: NOW });
    const id = idOf(db, BILL_4321);
    expect(row(db, id)).toMatchObject({ flow: "internal", flags: [] });
    expect(stored(db, id)).toMatchObject({
      internal: 1,
      internal_by_user: 0,
      possible_card_bill: 0,
      card_bill_account_id: accountId(db, "visaCal", "4321"),
      card_bill_style: "credit",
      card_bill_date: "2026-03-10",
      card_bill_txn_id: null,
    });
    // The card rows still count as the spending, and stay free for an exact line.
    for (const id of idsOf(db, "סופר הדר")) expect(row(db, id).flow).toBe("spending");
    ingest(db, [bank([line("2026-03-11", -20000, "כ.א.ל חיוב")])], { now: NOW });
    expect(row(db, idOf(db, "כ.א.ל חיוב")).flow).toBe("internal");
  });

  it("a credit bill far from any billing day has no bill date", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-25", -5000, BILL_4321)])], { now: NOW });
    expect(stored(db, idOf(db, BILL_4321))).toMatchObject({ internal: 1, card_bill_style: "credit", card_bill_date: null });
  });

  it("a debit card's numbered line is internal in debit style, paying no single row", () => {
    const db = newDb();
    debitCard(db, "8765");
    ingest(db, [card("8765", [charge("2026-03-03", -4500, "מאפייה", "2026-03-04")])], { now: NOW });
    ingest(db, [bank([line("2026-03-20", -9999, BILL_8765)])], { now: NOW });
    expect(stored(db, idOf(db, BILL_8765))).toMatchObject({
      internal: 1,
      card_bill_style: "debit",
      card_bill_txn_id: null,
      card_bill_date: null,
    });
  });

  it("exact matches still win and still use up the card rows", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -20000, BILL_4321), line("2026-03-11", -20000, "כ.א.ל חיוב")])], { now: NOW });
    expect(stored(db, idOf(db, BILL_4321))).toMatchObject({ internal: 1, card_bill_date: "2026-03-10" });
    // The cycle is taken, so the numberless line finds nothing and stays flagged.
    expect(row(db, idOf(db, "כ.א.ל חיוב"))).toMatchObject({ flow: "spending", flags: expect.arrayContaining(["possible_card_bill"]) });
  });

  it("two synced cards with the same last 4 decide nothing", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle()), card("55554321", [])], { now: NOW });
    ingest(db, [bank([line("2026-03-12", -21500, BILL_4321)])], { now: NOW });
    expect(row(db, idOf(db, BILL_4321))).toMatchObject({ flow: "spending", flags: expect.arrayContaining(["possible_card_bill"]) });
  });

  it("a line naming an unsynced card's number stays spending and flagged", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-12", -21500, "חיוב לכרטיס ויזה 5555")])], { now: NOW });
    expect(row(db, idOf(db, "חיוב לכרטיס ויזה 5555"))).toMatchObject({
      flow: "spending",
      flags: ["uncategorized", "possible_card_bill"],
    });
  });

  it("a longer number or a date never names a card", () => {
    const db = newDb();
    ingest(db, [card("1234", cycle()), card("2025", [])], { now: NOW });
    const lines = ["אסמכתא 98761234", "הוראת קבע 12/2025", "חיוב לכרטיס ויזה 98761234"];
    ingest(db, [bank(lines.map((d, i) => line(`2026-03-2${i}`, -7700, d)))], { now: NOW });
    expect(stored(db, idOf(db, lines[0] as string))).toMatchObject({ internal: 0, possible_card_bill: 0 });
    expect(stored(db, idOf(db, lines[1] as string))).toMatchObject({ internal: 0, possible_card_bill: 0 });
    expect(stored(db, idOf(db, lines[2] as string))).toMatchObject({ internal: 0, possible_card_bill: 1 });
  });

  it("a standalone 1234 in a line that is not a card pattern names card 1234", () => {
    const db = newDb();
    ingest(db, [card("1234", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-09", -18000, "הוראת קבע 1234")])], { now: NOW });
    expect(stored(db, idOf(db, "הוראת קבע 1234"))).toMatchObject({
      internal: 1,
      card_bill_account_id: accountId(db, "visaCal", "1234"),
      card_bill_date: "2026-03-10",
    });
  });

  it("a year-like number on a line with no card wording names no card", () => {
    const db = newDb();
    ingest(db, [card("2025", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-09", -18000, "ארנונה 2025"), line("2026-03-09", -5000, "ביטוח 1990")])], {
      now: NOW,
    });
    expect(stored(db, idOf(db, "ארנונה 2025"))).toMatchObject({ internal: 0, possible_card_bill: 0 });
    ingest(db, [card("1990", [])], { now: NOW });
    expect(stored(db, idOf(db, "ביטוח 1990"))).toMatchObject({ internal: 0, possible_card_bill: 0 });
  });

  it("a line with card wording keeps a year-like card number", () => {
    const db = newDb();
    ingest(db, [card("2025", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-12", -21500, "חיוב לכרטיס ויזה 2025"), line("2026-03-12", -900, "כאל 2099")])], {
      now: NOW,
    });
    expect(stored(db, idOf(db, "חיוב לכרטיס ויזה 2025"))).toMatchObject({
      internal: 1,
      card_bill_account_id: accountId(db, "visaCal", "2025"),
    });
    ingest(db, [card("2099", [])], { now: NOW });
    expect(stored(db, idOf(db, "כאל 2099"))).toMatchObject({
      internal: 1,
      card_bill_account_id: accountId(db, "visaCal", "2099"),
    });
  });

  it("money in and cash withdrawals are never taken", () => {
    const db = newDb();
    ingest(db, [card("1234", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-09", 18000, "זיכוי 1234"), line("2026-03-09", -20000, "משיכת מזומן 1234")])], {
      now: NOW,
    });
    expect(row(db, idOf(db, "זיכוי 1234")).flow).toBe("income");
    expect(row(db, idOf(db, "משיכת מזומן 1234")).flow).toBe("spending");
  });

  it("the user's word survives every recompute and sync", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-12", -21500, BILL_4321), line("2026-03-13", -900, BILL_8765)])], { now: NOW });
    const notABill = idOf(db, BILL_4321);
    setInternalByUser(db, [notABill], false, NOW);
    const excluded = idOf(db, BILL_8765);
    updateTransactions(db, [excluded], { excluded: true }, NOW);
    ingest(db, [card("8765", [])], { now: NOW });
    ingest(db, [card("4321", cycle())], { now: NOW });
    recomputeCardBills(db);
    expect(stored(db, notABill)).toMatchObject({ internal: 0, internal_by_user: 1, possible_card_bill: 0 });
    expect(row(db, notABill).flow).toBe("spending");
    expect(stored(db, excluded)).toMatchObject({ internal: 0, excluded: 1 });
  });

  it("every line it takes shows in the Card bills filter", () => {
    const db = newDb();
    ingest(db, [card("4321", cycle())], { now: NOW });
    ingest(db, [bank([line("2026-03-12", -21500, BILL_4321)])], { now: NOW });
    expect(listTransactions(db, { flows: ["internal"] }).map((t) => t.id)).toContain(idOf(db, BILL_4321));
  });
});

// Spec 44 A: Undo of a card-bill answer puts each row back exactly.
describe("restoreInternal (undo of a card-bill answer, spec 44)", () => {
  const SECOND = "כ.א.ל חיוב";
  const cardBillColumns = (db: Db, id: number) => {
    const r = stored(db, id);
    return {
      internal: r.internal,
      internal_by_user: r.internal_by_user,
      possible_card_bill: r.possible_card_bill,
      card_bill_account_id: r.card_bill_account_id,
      card_bill_style: r.card_bill_style,
      card_bill_txn_id: r.card_bill_txn_id,
      card_bill_date: r.card_bill_date,
    };
  };

  /** Card 4321 with ₪200 billed on 03-10, and two bank lines of ₪200: one paired, one flagged. */
  function twoLines(): { db: Db; ids: number[] } {
    const db = newDb();
    ingest(db, [card("4321", [charge("2026-03-01", -20000, "סופר הדר", "2026-03-10")])], { now: NOW });
    ingest(db, [bank([line("2026-03-10", -20000, BILL_4321), line("2026-03-11", -20000, SECOND)])], { now: NOW });
    return { db, ids: [idOf(db, BILL_4321), idOf(db, SECOND)] };
  }

  const both = (db: Db, ids: number[]) => ids.map((id) => cardBillColumns(db, id));

  it("'Count it as spending' on the paired line, then Undo, leaves both lines and the total as before", () => {
    const { db, ids } = twoLines();
    const [paired, other] = ids as [number, number];
    expect(row(db, paired).flow).toBe("internal");
    expect(row(db, other)).toMatchObject({ flow: "spending", flags: expect.arrayContaining(["possible_card_bill"]) });
    const lines = both(db, ids);
    const spending = monthSummary(db, "2026-03").spending;

    const { before } = setInternalByUser(db, [paired], false, NOW);
    expect(row(db, other).flow).toBe("internal");
    expect(restoreInternal(db, before, NOW)).toEqual({ updated: 1 });

    expect(both(db, ids)).toEqual(lines);
    expect(monthSummary(db, "2026-03").spending).toBe(spending);
  });

  it("a line the user had marked stays the user's, with the card rows it used up", () => {
    const { db, ids } = twoLines();
    const [marked, other] = ids as [number, number];
    // Handed back and marked again: the user's mark with the match still on it.
    setInternalByUser(db, [marked], true, NOW);
    expect(stored(db, marked)).toMatchObject({ internal_by_user: 1, card_bill_style: "credit" });
    const lines = both(db, ids);
    const spending = monthSummary(db, "2026-03").spending;

    for (const answer of [false, null]) {
      const { before } = setInternalByUser(db, [marked], answer, NOW);
      restoreInternal(db, before, NOW);
      expect(both(db, ids)).toEqual(lines);
      expect(row(db, other).flow).toBe("spending");
      expect(monthSummary(db, "2026-03").spending).toBe(spending);
    }
  });

  it("a flagged line goes back to flagged after either answer", () => {
    const { db, ids } = twoLines();
    const other = ids[1] as number;
    const lines = both(db, ids);
    for (const answer of [true, false]) {
      const { before } = setInternalByUser(db, [other], answer, NOW);
      restoreInternal(db, before, NOW);
      expect(both(db, ids)).toEqual(lines);
    }
  });

  it("leaves the link empty when the paid card row was deleted for good meanwhile", () => {
    const db = newDb();
    debitCard(db, "8765");
    ingest(db, [card("8765", [charge("2026-03-03", -4500, "מאפייה", "2026-03-04")])], { now: NOW });
    ingest(db, [bank([line("2026-03-04", -4500, BILL_8765)])], { now: NOW });
    const id = idOf(db, BILL_8765);
    setInternalByUser(db, [id], true, NOW);
    const { before } = setInternalByUser(db, [id], false, NOW);
    const purchase = idOf(db, "מאפייה");
    trashTransactions(db, [purchase], NOW);
    deleteForGood(db, [purchase], NOW);
    restoreInternal(db, before, NOW);
    expect(stored(db, id)).toMatchObject({ internal: 1, internal_by_user: 1, card_bill_txn_id: null });
  });

  it("refuses a malformed list and changes nothing", () => {
    const { db, ids } = twoLines();
    const [paired] = ids as [number, number];
    const { before } = setInternalByUser(db, [paired], false, NOW);
    const state = before[0] as (typeof before)[number];
    const lines = both(db, ids);
    for (const bad of [
      null,
      [{ ...state, id: 0 }],
      [{ ...state, internal: 1 }],
      [{ ...state, cardBillStyle: "weekly" }],
      [{ ...state, cardBillDate: "10.03.2026" }],
      [{ id: paired }],
      [state, state],
    ]) {
      expect(() => restoreInternal(db, bad as never, NOW)).toThrow("BAD_REQUEST");
    }
    expect(both(db, ids)).toEqual(lines);
    expect(restoreInternal(db, [], NOW)).toEqual({ updated: 0 });
  });
});

describe("one bank line per card purchase (a user report, 2026-12-05)", () => {
  it("a bank line spelled מסטרקרד pairs with the same-amount card purchase, so it counts once", () => {
    const db = newDb();
    ingest(db, [card("7788", [charge("2026-11-24", -12345, "GAME STORE", "2026-11-25")])], { now: NOW });
    ingest(db, [bank([line("2026-11-25", -12345, "מסטרקרד")])], { now: NOW });

    expect(row(db, idOf(db, "מסטרקרד"))).toMatchObject({ flow: "internal" });
    expect(monthSummary(db, "2026-11").spending).toBe(12345);
  });
});

describe("Isracard Direct and the card a bill pays (a user report, 2026-12-05)", () => {
  it("a דירקט מצטבר line pairs with the card's purchases, and the row names the card it pays", () => {
    const db = newDb();
    ingest(db, [card("6655", [charge("2026-11-20", -4000, "SHOP A", "2026-11-21"), charge("2026-11-20", -1500, "SHOP B", "2026-11-21")])], {
      now: NOW,
    });
    ingest(db, [bank([line("2026-11-21", -5500, "דירקט מצטבר")])], { now: NOW });

    const bill = row(db, idOf(db, "דירקט מצטבר"));
    expect(bill).toMatchObject({ flow: "internal", paysCardAccountId: accountId(db, "visaCal", "6655") });
    expect(monthSummary(db, "2026-11").spending).toBe(5500);
  });

  it("an ordinary row pays no card", () => {
    const db = newDb();
    ingest(db, [bank([line("2026-11-21", -700, "מכולת")])], { now: NOW });
    expect(row(db, idOf(db, "מכולת")).paysCardAccountId).toBeNull();
  });
});

describe("a card bill nothing matched still names its card when it can (owner, 2026-12-05)", () => {
  it("the only synced card is named on a דירקט line with no matching purchases", () => {
    const db = newDb();
    ingest(db, [card("4433", [charge("2026-11-02", -1000, "SHOP", "2026-11-03")])], { now: NOW });
    ingest(db, [bank([line("2026-11-20", -9999, "דירקט")])], { now: NOW });

    const r = row(db, idOf(db, "דירקט"));
    expect(r.flags).toContain("possible_card_bill");
    expect(r.flow).toBe("spending");
    expect(r.paysCardAccountId).toBe(accountId(db, "visaCal", "4433"));
  });

  it("with two possible cards it names none", () => {
    const db = newDb();
    ingest(db, [card("4433", []), card("8877", [])], { now: NOW });
    ingest(db, [bank([line("2026-11-20", -9999, "דירקט")])], { now: NOW });
    expect(row(db, idOf(db, "דירקט")).paysCardAccountId).toBeNull();
  });
});

describe("Direct cards: per purchase, by the purchase day (a user report, 2026-12-05)", () => {
  it("a bank דירקט line pairs with the same purchase even when the card company reports a later billing day", () => {
    const db = newDb();
    // Purchase on 20 November, billed by the card company on 10 December.
    ingest(db, [card("3311", [charge("2026-11-20", -4660, "SHOP", "2026-12-10")])], { now: NOW });
    ingest(db, [bank([line("2026-11-20", -4660, "דירקט")])], { now: NOW });
    expect(row(db, idOf(db, "דירקט"))).toMatchObject({ flow: "internal", paysCardAccountId: accountId(db, "visaCal", "3311") });
  });

  it("with two cards, an unmatched דירקט line names the card set to charged per purchase", () => {
    const db = newDb();
    ingest(db, [card("1111", []), card("2222", [])], { now: NOW });
    setCardMode(db, accountId(db, "visaCal", "2222"), "debit");
    ingest(db, [bank([line("2026-11-20", -9999, "דירקט")])], { now: NOW });
    expect(row(db, idOf(db, "דירקט"))).toMatchObject({ flow: "spending", paysCardAccountId: accountId(db, "visaCal", "2222") });
  });
});

describe("an unmatched card bill names its card by a same-amount charge (owner, 2026-12-06)", () => {
  it("of several cards, the one with a charge of that amount a day before", () => {
    const db = newDb();
    ingest(db, [card("1417", [charge("2026-12-01", -1400, "CAFE", "2027-01-10")]), card("8033", [charge("2026-12-01", -10200, "BIT", "2027-01-10")])], {
      now: NOW,
    });
    // A temporary bank charge naming no card, a day after the card charge.
    ingest(db, [bank([line("2026-12-02", -10200, "חיוב זמני למפתח מזומן")])], { now: NOW });
    const r = row(db, idOf(db, "חיוב זמני למפתח מזומן"));
    expect(r.paysCardAccountId).toBe(accountId(db, "visaCal", "8033"));
  });
});

// Spec 61: card bills pair more (still to the agora) and say which card and why.
const TEMPORARY = "חיוב זמני למפתח מזומן";
const DIRECT_LINE = "דירקט";
const CAL_BILL = "כאל חיוב";
const GENERIC = "כרטיס אשראי";

const cal = (db: Db, last4: string) => accountId(db, "visaCal", last4);
const bankLines = (db: Db, ...lines: ReturnType<typeof line>[]) => ingest(db, [bank(lines)], { now: NOW });
const cards = (db: Db, ...accounts: ReturnType<typeof card>[]) => ingest(db, accounts, { now: NOW });
const purchase = (date: string, amount: number, description: string, billed = date) => charge(date, amount, description, billed);

function expectPaid(db: Db, description: string, last4: string): void {
  expect(row(db, idOf(db, description))).toMatchObject({ flow: "internal", flags: [], paysCardAccountId: cal(db, last4) });
}

function expectFlagged(db: Db, description: string): void {
  expect(row(db, idOf(db, description))).toMatchObject({
    flow: "spending",
    flags: expect.arrayContaining(["possible_card_bill"]),
  });
}

describe("the wider window for one purchase (spec 61)", () => {
  it("a Direct line 5 days after the purchase pairs, 8 days after does not", () => {
    for (const [date, paired] of [
      ["2026-03-08", true],
      ["2026-03-10", true],
      ["2026-03-11", false],
    ] as const) {
      const db = newDb();
      cards(db, card("4321", [purchase("2026-03-03", -4500, "מאפייה")]));
      bankLines(db, line(date, -4500, DIRECT_LINE));
      expect(row(db, idOf(db, DIRECT_LINE)).flow, date).toBe(paired ? "internal" : "spending");
    }
  });

  it("either of the card row's days can be the near one", () => {
    const db = newDb();
    cards(db, card("4321", [purchase("2026-03-03", -4500, "קפה", "2026-04-10"), purchase("2026-02-01", -700, "מכולת", "2026-03-04")]));
    bankLines(db, line("2026-03-09", -4500, DIRECT_LINE), line("2026-03-10", -700, "ויזה"));
    expectPaid(db, DIRECT_LINE, "4321");
    expectPaid(db, "ויזה", "4321");
  });

  it("the nearest pairing still wins", () => {
    const db = newDb();
    debitCard(db, "4321");
    cards(db, card("4321", [purchase("2026-03-02", -4500, "רחוק"), purchase("2026-03-07", -4500, "קרוב")]));
    bankLines(db, line("2026-03-08", -4500, DIRECT_LINE));
    expect(stored(db, idOf(db, DIRECT_LINE)).card_bill_txn_id).toBe(idOf(db, "קרוב"));
  });

  it("a far line naming the card never takes the row a near numberless line pays for", () => {
    const db = newDb();
    debitCard(db, "4321");
    cards(db, card("4321", [purchase("2026-03-03", -4500, "מאפייה")]));
    bankLines(db, line("2026-03-09", -4500, BILL_4321), line("2026-03-04", -4500, DIRECT_LINE));
    expect(stored(db, idOf(db, DIRECT_LINE)).card_bill_txn_id).toBe(idOf(db, "מאפייה"));
    expectPaid(db, BILL_4321, "4321");
  });

  it("a billing day of several purchases keeps the 3-day window", () => {
    const db = newDb();
    cards(db, card("4321", cycle()));
    bankLines(db, line("2026-03-15", -20000, CAL_BILL));
    expectFlagged(db, CAL_BILL);
  });
});

describe("one bill for several cards of a company (spec 61)", () => {
  const shared = () => [
    card("1111", [purchase("2026-02-11", -30000, "א", "2026-03-10"), purchase("2026-02-12", -20000, "ב", "2026-03-10")]),
    card("2222", [purchase("2026-02-13", -6000, "ג", "2026-03-10"), purchase("2026-02-14", -4000, "ד", "2026-03-10")]),
  ];

  it("pays the shared billing day, names the card with the most of it and uses up every row", () => {
    const db = newDb();
    cards(db, ...shared());
    bankLines(db, line("2026-03-11", -60000, CAL_BILL));
    expectPaid(db, CAL_BILL, "1111");
    expect(stored(db, idOf(db, CAL_BILL))).toMatchObject({ card_bill_style: "credit", card_bill_date: "2026-03-10", card_bill_txn_id: null });
    expect(monthSummary(db, "2026-03").spending).toBe(0);
    // Neither card's own part is free for another line.
    bankLines(db, line("2026-03-10", -30000, "ויזה"), line("2026-03-10", -6000, "מאסטרקארד"));
    expectFlagged(db, "ויזה");
    expectFlagged(db, "מאסטרקארד");
  });

  it("goes to the lowest id on a tie", () => {
    const db = newDb();
    cards(db, card("2222", [purchase("2026-02-11", -5000, "א", "2026-03-10")]), card("1111", [purchase("2026-02-12", -5000, "ב", "2026-03-10")]));
    bankLines(db, line("2026-03-10", -10000, CAL_BILL));
    expectPaid(db, CAL_BILL, "2222");
  });

  it("a generic line naming no company does not add cards together", () => {
    const db = newDb();
    cards(db, ...shared());
    bankLines(db, line("2026-03-10", -60000, GENERIC));
    expectFlagged(db, GENERIC);
  });

  it("a Direct line is not a monthly bill, so it does not add cards together", () => {
    const db = newDb();
    cards(db, ...shared());
    bankLines(db, line("2026-03-10", -60000, "כאל דירקט"));
    expectFlagged(db, "כאל דירקט");
  });

  it("when one card's own day fits, that card alone is paid", () => {
    const db = newDb();
    cards(db, card("1111", [purchase("2026-02-11", -1000, "א", "2026-03-10")]), card("2222", [purchase("2026-02-12", -5000, "ב", "2026-03-10")]));
    bankLines(db, line("2026-03-10", -5000, CAL_BILL), line("2026-03-11", -1000, "כ.א.ל חיוב"));
    expectPaid(db, CAL_BILL, "2222");
    expectPaid(db, "כ.א.ל חיוב", "1111");
  });

  it("an excluded or hand-marked shared bill still uses up every card's rows", () => {
    for (const decide of [
      (db: Db, id: number) => updateTransactions(db, [id], { excluded: true }, NOW),
      (db: Db, id: number) => setInternalByUser(db, [id], true, NOW),
    ]) {
      const db = newDb();
      cards(db, ...shared());
      bankLines(db, line("2026-03-10", -60000, CAL_BILL));
      decide(db, idOf(db, CAL_BILL));
      bankLines(db, line("2026-03-11", -10000, "כ.א.ל חיוב"), line("2026-03-11", -50000, "ויזה"));
      expectFlagged(db, "כ.א.ל חיוב");
      expectFlagged(db, "ויזה");
    }
  });
});

describe("a pending card row that goes final under a new id (spec 61)", () => {
  it.each([TEMPORARY, DIRECT_LINE])("the %s line moves to the final row", (text) => {
    const db = newDb();
    debitCard(db, "4321");
    cards(db, card("4321", [txn({ date: "2026-03-20", amount: -3000, description: "SHOP PENDING", status: "pending" })]));
    bankLines(db, line("2026-03-21", -3000, text));
    const id = idOf(db, text);
    expect(stored(db, id)).toMatchObject({ internal: 1, card_bill_txn_id: idOf(db, "SHOP PENDING") });

    // The same purchase, final, under another name: the pending row is dropped.
    cards(db, card("4321", [purchase("2026-03-20", -3000, "SHOP LTD", "2026-03-22")]));
    expect(row(db, idOf(db, "SHOP PENDING")).flow).toBe("gone");
    expect(stored(db, id)).toMatchObject({ internal: 1, card_bill_txn_id: idOf(db, "SHOP LTD") });
    expect(monthSummary(db, "2026-03").spending).toBe(3000);
  });
});

describe("Discount's temporary line and its final line (spec 61)", () => {
  const coffee = () => card("4321", [purchase("2026-03-20", -4500, "קפה")]);
  const temporary = line("2026-03-20", -4500, TEMPORARY);
  const final = line("2026-03-23", -4500, DIRECT_LINE);

  it.each([
    ["temporary first", "debit", temporary, final],
    ["final first", "debit", final, temporary],
    ["temporary first", "credit", temporary, final],
    ["final first", "credit", final, temporary],
  ] as const)("count once, %s, a %s card", (_, mode, first, second) => {
    const db = newDb();
    cards(db, coffee());
    setCardMode(db, cal(db, "4321"), mode);
    bankLines(db, first);
    bankLines(db, second);
    expectPaid(db, TEMPORARY, "4321");
    expectPaid(db, DIRECT_LINE, "4321");
    // The final line has the card row; the temporary one has none.
    const held = stored(db, idOf(db, DIRECT_LINE));
    expect(held.card_bill_txn_id ?? held.card_bill_date).not.toBeNull();
    expect(stored(db, idOf(db, TEMPORARY))).toMatchObject({ card_bill_txn_id: null, card_bill_date: null });
    expect(monthSummary(db, "2026-03").spending).toBe(4500);
    expect(recomputeCardBills(db).changed).toBe(0);
  });

  it("with two same purchases each line takes its own row", () => {
    const db = newDb();
    debitCard(db, "4321");
    cards(db, card("4321", [purchase("2026-03-20", -4500, "קפה"), purchase("2026-03-20", -4500, "מאפה")]));
    bankLines(db, temporary, final);
    const paid = [TEMPORARY, DIRECT_LINE].map((d) => stored(db, idOf(db, d)).card_bill_txn_id);
    expect(new Set(paid)).toEqual(new Set([idOf(db, "קפה"), idOf(db, "מאפה")]));
    expect(monthSummary(db, "2026-03").spending).toBe(9000);
  });

  it("one final line covers one temporary line only", () => {
    const db = newDb();
    cards(db, coffee());
    bankLines(db, temporary, temporary, final);
    expect(idsOf(db, TEMPORARY).map((id) => row(db, id).flow).sort()).toEqual(["internal", "spending"]);
  });

  it("a temporary line stays when the other line took no card row, or is more than 7 days away", () => {
    const db = newDb();
    cards(db, card("4321", []));
    bankLines(db, temporary, final);
    expectFlagged(db, TEMPORARY);
    expectFlagged(db, DIRECT_LINE);

    const far = newDb();
    cards(far, card("4321", [purchase("2026-03-27", -4500, "קפה")]));
    bankLines(far, temporary, line("2026-03-28", -4500, DIRECT_LINE));
    expectFlagged(far, TEMPORARY);
  });

  it("an excluded final line that holds the row still covers the temporary one", () => {
    const db = newDb();
    cards(db, coffee());
    bankLines(db, final);
    updateTransactions(db, [idOf(db, DIRECT_LINE)], { excluded: true }, NOW);
    bankLines(db, temporary);
    expectPaid(db, TEMPORARY, "4321");
  });
});

describe("why a card bill did not pair, and which cards it can pay (spec 61)", () => {
  const hint = (db: Db, description: string) => {
    const r = row(db, idOf(db, description));
    return { candidates: r.cardCandidates, reason: r.cardBillReason };
  };

  it("no_card: no synced card of the company the line names", () => {
    const db = newDb();
    cards(db, card("4321", cycle()));
    bankLines(db, line("2026-03-10", -20000, "ישראכרט"));
    expect(hint(db, "ישראכרט")).toEqual({ candidates: [], reason: { code: "no_card" } });
  });

  it("no_purchase: nothing on the card fits, so it is likely a card not synced here", () => {
    const db = newDb();
    cards(db, card("4321", [purchase("2026-03-10", -100, "משהו")]));
    bankLines(db, line("2026-03-10", -9999, DIRECT_LINE));
    expect(hint(db, DIRECT_LINE)).toEqual({ candidates: [cal(db, "4321")], reason: { code: "no_purchase" } });
    expect(row(db, idOf(db, DIRECT_LINE)).paysCardAccountId).toBe(cal(db, "4321"));
  });

  it("same_amount_far: how many days away the same amount is", () => {
    const db = newDb();
    cards(db, card("4321", [purchase("2026-03-01", -9999, "רחוק"), purchase("2026-02-01", -9999, "רחוק יותר")]));
    bankLines(db, line("2026-03-11", -9999, DIRECT_LINE));
    expect(hint(db, DIRECT_LINE).reason).toEqual({ code: "same_amount_far", accountId: cal(db, "4321"), days: 10 });
  });

  it("same_amount_far: a billing day with the exact sum, too late for a credit cycle", () => {
    const db = newDb();
    cards(db, card("4321", cycle()));
    bankLines(db, line("2026-03-15", -20000, CAL_BILL));
    expect(hint(db, CAL_BILL).reason).toEqual({ code: "same_amount_far", accountId: cal(db, "4321"), days: 5 });
  });

  it("same_amount_taken: the charge already pays another line", () => {
    const db = newDb();
    cards(db, card("4321", [purchase("2026-03-10", -9999, "חד")]));
    bankLines(db, line("2026-03-10", -9999, DIRECT_LINE), line("2026-03-11", -9999, "דיירקט"));
    expect(hint(db, "דיירקט").reason).toEqual({ code: "same_amount_taken", accountId: cal(db, "4321") });
  });

  it("bill_day_differs: the gap to the nearest billing day", () => {
    const db = newDb();
    cards(db, card("4321", cycle()));
    bankLines(db, line("2026-03-10", -21000, CAL_BILL));
    expect(hint(db, CAL_BILL).reason).toEqual({ code: "bill_day_differs", accountId: cal(db, "4321"), gap: 1000 });
  });

  it("bill_day_differs skips a billing day another line paid, for the nearest unpaid one", () => {
    const db = newDb();
    cards(db, card("4321", cycle()), card("2222", [purchase("2026-03-03", -5000, "אחר")]));
    bankLines(db, line("2026-03-10", -20000, CAL_BILL), line("2026-03-11", -21000, "כאל"));
    expectPaid(db, CAL_BILL, "4321");
    expect(hint(db, "כאל").reason).toEqual({ code: "bill_day_differs", accountId: cal(db, "2222"), gap: 16000 });
  });

  it.each([
    ["by its amount", CAL_BILL, -20000],
    ["by its number", "כאל חיוב לכרטיס 4321", -19000],
    ["by hand", "חיוב אחר", -19000],
  ])("with the only billing day paid %s, the next reason applies", (how, description, amount) => {
    const db = newDb();
    cards(db, card("4321", cycle()));
    bankLines(db, line("2026-03-10", amount, description), line("2026-03-11", -21000, "כאל"));
    if (how === "by hand") setCardBillByUser(db, idOf(db, description), cal(db, "4321"), NOW);
    expectPaid(db, description, "4321");
    expect(hint(db, "כאל").reason).toEqual({ code: "no_purchase" });
  });

  it("a pending card row is no billing day, even with the processed date Cal gives it", () => {
    const db = newDb();
    const pending = txn({ date: "2026-03-09", amount: -500, description: "בדרך", processedDate: "2026-03-09", status: "pending" });
    cards(db, card("4321", [pending]));
    bankLines(db, line("2026-03-10", -20000, CAL_BILL));
    expect(hint(db, CAL_BILL).reason).toEqual({ code: "no_purchase" });
  });

  it("lists the cards with the same amount first, nearest first, then the rest by id", () => {
    const db = newDb();
    cards(
      db,
      card("1111", []),
      card("2222", [purchase("2026-02-10", -9999, "לפני חודש")]),
      card("3333", [purchase("2026-02-25", -9999, "לפני שבועיים")]),
      card("4444", []),
    );
    bankLines(db, line("2026-03-12", -9999, CAL_BILL));
    expect(hint(db, CAL_BILL).candidates).toEqual([cal(db, "3333"), cal(db, "2222"), cal(db, "1111"), cal(db, "4444")]);
    // Several candidates: no single card is named.
    expect(row(db, idOf(db, CAL_BILL)).paysCardAccountId).toBeNull();
  });

  it("a Direct line's candidates are the cards charged per purchase", () => {
    const db = newDb();
    cards(db, card("1111", []));
    debitCard(db, "2222");
    bankLines(db, line("2026-03-12", -9999, DIRECT_LINE));
    expect(hint(db, DIRECT_LINE).candidates).toEqual([cal(db, "2222")]);
  });

  it("only a flagged row carries them", () => {
    const db = newDb();
    cards(db, card("4321", cycle()));
    bankLines(db, line("2026-03-10", -20000, CAL_BILL), line("2026-03-10", -5, "מכולת"));
    for (const t of listTransactions(db)) {
      expect(t.cardCandidates).toBeUndefined();
      expect(t.cardBillReason).toBeUndefined();
    }
  });
});

describe("setCardBillByUser (spec 61)", () => {
  function ledger() {
    const db = newDb();
    cards(db, card("1111", []), card("2222", [purchase("2026-03-01", -9999, "רחוק")]));
    bankLines(db, line("2026-03-12", -9999, CAL_BILL));
    return { db, id: idOf(db, CAL_BILL) };
  }

  it("marks the line as paying that card, using up no card rows", () => {
    const { db, id } = ledger();
    expect(setCardBillByUser(db, id, cal(db, "2222"), NOW).updated).toBe(1);
    expectPaid(db, CAL_BILL, "2222");
    expect(stored(db, id)).toMatchObject({ internal_by_user: 1, card_bill_style: null, card_bill_txn_id: null, card_bill_date: null });
    bankLines(db, line("2026-03-02", -9999, DIRECT_LINE));
    expectPaid(db, DIRECT_LINE, "2222");
    expect(recomputeCardBills(db).changed).toBe(0);
    expectPaid(db, CAL_BILL, "2222");
  });

  it("Undo puts the line back as it was", () => {
    const { db, id } = ledger();
    const before = stored(db, id);
    const { before: states } = setCardBillByUser(db, id, cal(db, "1111"), NOW);
    restoreInternal(db, states, NOW);
    expect(stored(db, id)).toEqual({ ...before, updated_at: NOW.toISOString() });
    expectFlagged(db, CAL_BILL);
  });

  it("rejects an account that is not a card, and changes nothing", () => {
    const { db, id } = ledger();
    const bankId = (db.prepare("SELECT id FROM accounts WHERE kind = 'bank'").get() as { id: number }).id;
    const before = snapshot(db);
    for (const bad of [bankId, 999, 0, 1.5]) {
      expect(() => setCardBillByUser(db, id, bad)).toThrow("BAD_REQUEST");
    }
    expect(snapshot(db)).toEqual(before);
  });
});

describe("upgradeCardBills: rows already in a file, once (spec 61)", () => {
  const LATE = "דירקט"; // 5 days after its purchase: the old matcher left it flagged.
  const MARKED_PAIRS = "ויזה"; // marked by hand without a card, and the rules pair it.
  const MARKED_ALONE = "מאסטרקארד"; // marked by hand, nothing to pair it with.
  const SPENDING = "תשלום אשראי"; // marked as spending, though a row fits.
  const spending = (db: Db) => monthSummary(db, "2026-03").spending;

  /** A file as the old matcher and the old "This pays a card I track" left it. */
  function oldFile(): Db {
    const db = newDb();
    bankLines(db, line("2026-03-08", -4500, LATE), line("2026-03-10", -700, MARKED_PAIRS));
    bankLines(db, line("2026-03-10", -31000, MARKED_ALONE), line("2026-03-12", -900, SPENDING));
    setInternalByUser(db, [idOf(db, MARKED_PAIRS), idOf(db, MARKED_ALONE)], true, NOW);
    setInternalByUser(db, [idOf(db, SPENDING)], false, NOW);
    cards(db, card("4321", [purchase("2026-03-03", -4500, "א"), purchase("2026-03-09", -700, "ב"), purchase("2026-03-12", -900, "ג")]));
    db.prepare(
      `UPDATE transactions SET internal = 0, possible_card_bill = 1, card_bill_account_id = NULL, card_bill_style = NULL,
         card_bill_txn_id = NULL, card_bill_date = NULL WHERE id = ?`,
    ).run(idOf(db, LATE));
    return db;
  }

  it("pairs what the new rules pair and leaves the rest as the user left it", () => {
    const db = oldFile();
    const alone = stored(db, idOf(db, MARKED_ALONE));
    const spendingLine = stored(db, idOf(db, SPENDING));
    const before = spending(db);

    expect(upgradeCardBills(db)).toMatchObject({ handedBack: 1, flagged: 0 });

    expectPaid(db, LATE, "4321");
    expectPaid(db, MARKED_PAIRS, "4321");
    expect(stored(db, idOf(db, MARKED_PAIRS))).toMatchObject({ internal: 1, internal_by_user: 0, card_bill_date: "2026-03-09" });
    expect(stored(db, idOf(db, MARKED_ALONE))).toEqual(alone);
    expect(stored(db, idOf(db, SPENDING))).toEqual(spendingLine);
    expect(spending(db)).toBeLessThan(before);
  });

  it("runs once: the version is kept and a second run changes nothing", () => {
    const db = oldFile();
    upgradeCardBills(db);
    expect(getCardBillMatcherVersion(db)).toBe(CARD_BILL_MATCHER_VERSION);
    const after = snapshot(db);
    expect(upgradeCardBills(db)).toBeNull();
    expect(snapshot(db)).toEqual(after);
  });

  it("never unmarks a card bill, even one the matcher would not make now", () => {
    const db = newDb();
    cards(db, card("4321", []));
    bankLines(db, line("2026-03-10", -5000, CAL_BILL));
    const id = idOf(db, CAL_BILL);
    db.prepare("UPDATE transactions SET internal = 1, possible_card_bill = 0, card_bill_account_id = ? WHERE id = ?").run(cal(db, "4321"), id);
    const before = spending(db);
    upgradeCardBills(db);
    expect(stored(db, id)).toMatchObject({ internal: 1, card_bill_account_id: cal(db, "4321") });
    expect(spending(db)).toBe(before);
  });

  it("leaves a withdrawal marked by hand in the cash wallet's hands", () => {
    const db = newDb();
    addManualTransaction(db, { date: "2026-03-01", amount: -100, description: "קפה", categoryId: null, note: null }, NOW);
    bankLines(db, line("2026-03-10", -20000, "משיכת מזומן"));
    const id = idOf(db, "משיכת מזומן");
    setInternalByUser(db, [id], true, NOW);
    const before = stored(db, id);
    expect(upgradeCardBills(db)).toMatchObject({ handedBack: 0 });
    expect(stored(db, id)).toEqual(before);
  });
});
