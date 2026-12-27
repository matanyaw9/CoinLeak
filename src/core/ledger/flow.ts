// The meaning of a row (REQUIREMENTS section 4, money model) and why it needs
// review. Each rule exists once in TypeScript and once as SQL; a test proves
// they agree. Every query reads rows through LEDGER_SQL so none re-derives it.

import type { Agorot, CategoryKind, CategorySource, Flow, ReviewFlag } from "@shared/types";

export interface FlowFacts {
  amount: Agorot;
  /** The user moved the row to Trash (`trashed_at` is set). */
  trashed: boolean;
  /** A pending row the bank no longer reports (`gone_at` is set). */
  gone: boolean;
  /** The user chose to count that row anyway (spec 59). Only means something with `gone`. */
  goneCounted: boolean;
  excluded: boolean;
  internal: boolean;
  /** Matched to a Splitwise settle-up: the expenses behind it are counted already (spec 65). */
  settleUp: boolean;
  /** A Splitwise expense: money in on it is what the others owe the user, so less spending even without a category (spec 65). */
  sharedExpense: boolean;
  categoryKind: CategoryKind | null;
}

export function flowOf(f: FlowFacts): Flow {
  if (f.trashed) return "trashed";
  if (f.gone && !f.goneCounted) return "gone";
  if (f.excluded) return "excluded";
  if (f.internal || f.settleUp) return "internal";
  if (f.categoryKind === "transfer") return "transfer";
  if (f.amount > 0) return f.categoryKind === "expense" || (f.sharedExpense && f.categoryKind === null) ? "refund" : "income";
  return "spending";
}

export interface FlagFacts extends FlowFacts {
  categoryId: number | null;
  categorySource: CategorySource | null;
  possibleCardBill: boolean;
}

/**
 * Only rows that count in the totals need a look, plus gone rows, which wait
 * for the user to delete or count them. A trashed row never needs a look. A possible card bill is settled once the user
 * excludes it, marks it internal, or categorizes it by hand (they looked and
 * said what it is).
 */
export function flagsOf(f: FlagFacts): ReviewFlag[] {
  const flow = flowOf(f);
  if (flow === "gone") return ["gone"];
  const counted = flow === "spending" || flow === "income";
  const flags: ReviewFlag[] = [];
  if ((counted || flow === "refund") && f.categoryId === null) flags.push("uncategorized");
  if (counted && f.possibleCardBill && f.categorySource !== "user") flags.push("possible_card_bill");
  return flags;
}

/** Same rules as `flowOf`. Needs the joins of LEDGER_SQL. */
export const FLOW_SQL = `(CASE
  WHEN t.trashed_at IS NOT NULL THEN 'trashed'
  WHEN t.gone_at IS NOT NULL AND t.gone_counted = 0 THEN 'gone'
  WHEN t.excluded = 1 THEN 'excluded'
  WHEN t.internal = 1 OR paid_for.kind = 'payment' THEN 'internal'
  WHEN c.kind = 'transfer' THEN 'transfer'
  WHEN t.amount > 0 AND (c.kind = 'expense' OR (own.kind = 'expense' AND c.kind IS NULL)) THEN 'refund'
  WHEN t.amount > 0 THEN 'income'
  ELSE 'spending'
END)`;

const COUNTED_SQL = `${FLOW_SQL} IN ('spending', 'income')`;
const UNCATEGORIZED_SQL = `(${FLOW_SQL} IN ('spending', 'income', 'refund') AND t.category_id IS NULL)`;
const CARD_BILL_FLAG_SQL = `(${COUNTED_SQL} AND t.possible_card_bill = 1
  AND (t.category_source IS NULL OR t.category_source <> 'user'))`;
const GONE_FLAG_SQL = `(${FLOW_SQL} = 'gone')`;

/**
 * Splitwise rows that are no transaction of their own (spec 65): those linked to
 * a bank, card or cash row, which stands for both.
 */
export const HIDDEN_SHARED_SQL = "SELECT shared_id FROM shared_links";

/**
 * Every transaction with its flow and review flags. Use as a CTE:
 * `WITH ledger AS (${LEDGER_SQL}) SELECT ... FROM ledger`. A gone row keeps
 * its stored status ('pending'); readers show status 'gone' when flow is.
 *
 * Categories nest three levels (spec 34), so each row also carries its
 * category's parent and grandparent (null when there is none) and its
 * top-level category (`category_root_id`, null when uncategorized).
 *
 * `day` is the day a row is on for the user: the one they moved it to, else the
 * bank's (spec 66). Lists and sums go by `day`; `date` is only for matching what
 * the bank sent.
 *
 * `counted` is what every sum adds up: the amount, or the user's share when
 * the row is matched to a Splitwise expense (spec 65).
 */
export const LEDGER_SQL = `SELECT t.*,
  COALESCE(t.moved_to, t.date) AS day,
  c.kind AS category_kind,
  c.parent_id AS category_parent_id,
  cp.parent_id AS category_grandparent_id,
  COALESCE(cp.parent_id, c.parent_id, c.id) AS category_root_id,
  COALESCE(link.counted, t.amount) AS counted,
  link.shared_id AS matched_shared_id,
  ${FLOW_SQL} AS flow,
  ${UNCATEGORIZED_SQL} AS flag_uncategorized,
  ${CARD_BILL_FLAG_SQL} AS flag_possible_card_bill,
  ${GONE_FLAG_SQL} AS flag_gone
FROM transactions t
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN categories cp ON cp.id = c.parent_id
  LEFT JOIN shared_links link ON link.bank_id = t.id
  LEFT JOIN shared_expenses paid_for ON paid_for.transaction_id = link.shared_id
  LEFT JOIN shared_expenses own ON own.transaction_id = t.id
WHERE t.id NOT IN (${HIDDEN_SHARED_SQL})`;

/** Flows that make up "spending" in summaries; refunds reduce it. */
export const SPENDING_FLOWS_SQL = "('spending', 'refund')";
