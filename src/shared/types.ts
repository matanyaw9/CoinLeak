// Domain types shared by core, main and the window. This file is a contract
// between modules: change it only when a spec says so.

import type { ErrorCode } from "./errors";
import type { ProviderId } from "./providers";

/** Every provider of the registry in `providers.ts` (spec 08). */
export type { ProviderId };

/** Money in agorot (1 ILS = 100). Always an integer. Negative is money out. */
export type Agorot = number;
/** Calendar day in Israel time, `YYYY-MM-DD`. */
export type IsoDate = string;
/** Month, `YYYY-MM`. */
export type IsoMonth = string;

export type AccountKind = "bank" | "card";
export type CardMode = "credit" | "debit";
/** What a download can say about a row. */
export type ScrapedStatus = "pending" | "completed";
/** `gone`: a pending row that a later download no longer contains. */
export type TxnStatus = ScrapedStatus | "gone";
/** `transfer`: money moved to savings or investments (spec 14). */
export type CategoryKind = "expense" | "income" | "transfer";
export type CategorySource = "user" | "rule";

/**
 * What a row means for the totals. Derived from the row, never stored.
 * - spending: money out that counts as an expense
 * - income: money in that counts as income
 * - refund: money in on an expense category, reduces that category
 * - internal: moves between my own accounts, e.g. a card bill paid from the
 *   bank when that card's rows are also tracked. Counted zero times here
 *   because the card rows are the spending.
 * - excluded: the user said not to count it
 * - gone: a pending row the bank no longer reports; counts nowhere, unless the
 *   user chose to count it (spec 59), and then it has an ordinary flow
 * - trashed: the user moved the row to Trash; counts nowhere, restorable
 * - transfer: a row in a transfer category (savings, investments), either
 *   direction; neither spending nor income
 */
export type Flow = "spending" | "income" | "refund" | "internal" | "excluded" | "gone" | "trashed" | "transfer";

/** Why a row needs a human look. */
export type ReviewFlag = "uncategorized" | "possible_card_bill" | "gone";

/** Why a "card bill?" line paired with no card row (spec 61). `accountId` is the card it speaks of. */
export type CardBillReason =
  | { code: "same_amount_far"; accountId: number; days: number }
  | { code: "same_amount_taken"; accountId: number }
  | { code: "bill_day_differs"; accountId: number; gap: Agorot }
  | { code: "no_purchase" }
  | { code: "no_card" };

// ---- Scraper output (sync module produces, ledger consumes) ----

export interface ScrapedTransaction {
  date: IsoDate;
  processedDate: IsoDate | null;
  /** 0 on a pending foreign row means the shekel amount is not known yet; `originalAmount` holds the real one. */
  amount: Agorot;
  originalAmount: Agorot | null;
  originalCurrency: string | null;
  description: string;
  memo: string | null;
  status: ScrapedStatus;
  installment: { number: number; total: number } | null;
  /** Bank reference number. Stored, never trusted for identity. */
  identifier: string | null;
}

export interface ScrapedAccount {
  provider: ProviderId;
  /** Bank account number, or card last 4 digits. */
  accountNumber: string;
  balance: Agorot | null;
  transactions: ScrapedTransaction[];
}

// ---- Ledger read models (ledger produces, window renders) ----

export interface Account {
  id: number;
  provider: ProviderId;
  kind: AccountKind;
  accountNumber: string;
  name: string | null;
  cardMode: CardMode | null;
  lastSyncedAt: string | null;
  /** False when the user removed it from syncing (spec 15). Its rows stay and
   *  keep counting. Always set by core; absent only in older test fixtures. */
  syncEnabled?: boolean;
}

export interface Category {
  id: number;
  parentId: number | null;
  name: string;
  kind: CategoryKind;
  emoji: string | null;
  color: string | null;
  archived: boolean;
  /** Rows filed under it, trashed ones included (spec 15). Set by core. */
  rowCount?: number;
  /** Rules whose action sets it (spec 15). Set by core. */
  ruleCount?: number;
}

export interface TransactionRow {
  id: number;
  accountId: number;
  /** The day it is on: the one the user moved it to, else the bank's. */
  date: IsoDate;
  /** The bank's own date, when the user moved the row (spec 66). */
  originalDate: IsoDate | null;
  processedDate: IsoDate | null;
  /** 0 on a pending foreign row means the shekel amount is not known yet; `originalAmount` holds the real one. */
  amount: Agorot;
  /** What every sum adds up: `amount`, or the user's share when the row has a `match` (spec 65). */
  counted: Agorot;
  originalAmount: Agorot | null;
  originalCurrency: string | null;
  description: string;
  memo: string | null;
  status: TxnStatus;
  /**
   * spec 59: the bank no longer reports this pending row, whether the user counts it or not
   * (counted: `flow` and `status` are those of an ordinary row). Set by core.
   */
  dropped: boolean;
  installment: { number: number; total: number } | null;
  categoryId: number | null;
  categorySource: CategorySource | null;
  note: string | null;
  excluded: boolean;
  flow: Flow;
  flags: ReviewFlag[];
  /** The last rule, in order, that set this row's category or exclusion. */
  ruleId: number | null;
  /** spec 20: `manual` rows were typed in and can be edited. Set by core. */
  source?: TxnSource;
  /** spec 65: the row is an expense or settle-up from a Splitwise group. */
  shared?: SharedRowInfo;
  /** spec 65: the Splitwise expense or settle-up this payment is. The row then counts as `counted`, not `amount`. */
  match?: SharedMatchInfo;
  /** spec 20: a bank cash withdrawal counted as money moved into the cash wallet. Set by core. */
  movedToCash?: boolean;
  /** A card bill: the card account it pays (matched), or the one card a "card bill?" line can be for, or null. Set by core. */
  paysCardAccountId?: number | null;
  /** spec 61: on a "card bill?" line, the synced cards it can pay, nearest first. Set by core. */
  cardCandidates?: number[];
  /** spec 61: on a "card bill?" line, why no card row paired with it. Set by core. */
  cardBillReason?: CardBillReason;
  /** spec 55: how it was paid, or null for not set. A label only: no total changes. Set by core. */
  paidWith?: PaidWith | null;
  /** spec 55: who chose `paidWith`: the user, or a guess from the bank's text (`auto`). Set by core. */
  paidWithSource?: PaidWithSource | null;
}

/** spec 55 (F115): the fixed list of ways to pay. Words live in the window's strings. */
export const PAID_WITH = ["cash", "bit", "paybox", "card", "transfer", "standing_order", "other"] as const;
export type PaidWith = (typeof PAID_WITH)[number];
export type PaidWithSource = "user" | "auto";

/** A row's "paid with" and who chose it, so Undo can put both back (spec 55). */
export interface PaidWithState {
  id: number;
  paidWith: PaidWith | null;
  paidWithSource: PaidWithSource | null;
}

/** One day's money among the listed rows: the Transactions day subtotals. */
export interface DayTotal {
  date: IsoDate;
  /** Spending after refunds; negative when refunds were bigger. */
  spent: Agorot;
  income: Agorot;
}

/** The rows a filter matches, with each of their days' totals, newest day first. */
export interface TransactionList {
  rows: TransactionRow[];
  days: DayTotal[];
}

export interface TransactionFilter {
  from?: IsoDate;
  to?: IsoDate;
  accountIds?: number[];
  /** `null` inside the list means "uncategorized". */
  categoryIds?: (number | null)[];
  flows?: Flow[];
  search?: string;
  needsReview?: boolean;
  /** Leaves out card bills and other internal rows (spec 11). */
  hideInternal?: boolean;
  /** spec 17: true keeps only pending rows, false only settled ones. */
  pending?: boolean;
  /** spec 55: any of these ways to pay; `null` inside the list means "not set". */
  paidWith?: (PaidWith | null)[];
  /** spec 62: rows of at least this size, money in or out, inclusive. Zero or more. */
  amountMin?: Agorot;
  /** spec 62: rows of at most this size, inclusive. Never below `amountMin`. */
  amountMax?: Agorot;
  /** spec 17: row order. Defaults to `date`. */
  sort?: TransactionSort;
}

/**
 * spec 17. `date`: newest first. `amount_*`: by size (money in or out),
 * then newest. `name`: A to Z, Hebrew then English, numbers in natural
 * order. Ties always fall back to the newest id first.
 * spec 31: `date_asc` oldest first, `name_desc` Z to A.
 */
export type TransactionSort = "date" | "date_asc" | "amount_desc" | "amount_asc" | "name" | "name_desc" | "category" | "category_desc";

export interface TransactionPatch {
  categoryId?: number | null;
  note?: string | null;
  /** spec 66: puts the row on another day; null puts it back on the bank's. Not for cash rows, whose date is the user's own. */
  date?: IsoDate | null;
  excluded?: boolean;
  /** spec 59: count rows the bank dropped anyway. Only on dropped rows. */
  goneCounted?: boolean;
  /**
   * Who `excluded` belongs to, only with `excluded` (spec 13, for Undo).
   * Defaults to the user. `rule` or null hands the row back to the rules,
   * which run on it at once.
   */
  excludedSource?: ExcludedSource | null;
  /**
   * spec 55: how it was paid; null is "Not set". Set by the user, so a sync never changes it,
   * "Not set" included.
   */
  paidWith?: PaidWith | null;
  /** Who `paidWith` belongs to, only with `paidWith` (for Undo; null: nobody chose). Defaults to the user. */
  paidWithSource?: PaidWithSource | null;
}

export interface MonthSummary {
  month: IsoMonth;
  income: Agorot;
  /** Positive number: total money spent after refunds. */
  spending: Agorot;
  /** Net money moved to savings or investments (positive: moved out). Not spending. */
  transfers: Agorot;
  byCategory: { categoryId: number | null; amount: Agorot; count: number }[];
  /** Same money rolled up to top-level categories (null: uncategorized). */
  byParent: { categoryId: number | null; amount: Agorot; count: number }[];
  /** Cumulative spending per day of the month. */
  byDay: { date: IsoDate; amount: Agorot }[];
  needsReview: number;
}

export interface TrendPoint {
  month: IsoMonth;
  income: Agorot;
  spending: Agorot;
  byCategory: { categoryId: number | null; amount: Agorot }[];
  /** The month's spending rolled up to top-level
   *  categories, null for uncategorized, largest first. */
  byParent: { categoryId: number | null; amount: Agorot }[];
  /** With chosen categories: their spending one level down (spec 34), by
   *  direct child with everything under it, plus each category's own rows. */
  parts?: { categoryId: number | null; amount: Agorot }[];
}

export interface SyncResult {
  provider: ProviderId;
  accounts: number;
  newRows: number;
  updatedRows: number;
}

export type SyncStage =
  | "opening_browser"
  | "waiting_for_login"
  | "downloading"
  | "saving"
  | "done"
  | "failed";

export interface SyncProgress {
  provider: ProviderId;
  stage: SyncStage;
  /** What this sync downloads (spec 32). */
  scope?: SyncScope;
}

/** The fixed pages the app may open in the browser (F27, F28). */
export type AppLink = "feedback" | "star" | "releases";

export interface AppInfo {
  version: string;
  dataDir: string;
  dev: boolean;
  /** Built by the release workflow. Every other build shows a "dev" mark next to the version. */
  release: boolean;
  /** What a non-release build was made from; null in releases and without git. */
  build: DevBuild | null;
}

export interface DevBuild {
  /** The short commit. */
  commit: string;
  /** Built with changes not yet committed. */
  edited: boolean;
  /** Commits since this version was released; null when its tag is not here. */
  commits: number | null;
  /** The day of the last commit. */
  date: IsoDate;
  /** The last feature merged, from the merge's own words. */
  feature: string | null;
}

// ---- Rules (spec 07) ----

export type RuleMatchField = "description" | "memo";
/** Every mode ignores case and runs of whitespace. */
export type RuleMatchMode = "contains" | "starts_with" | "equals" | "regex";
/** `in`: money in (amount above zero). `out`: everything else, as in the flow. */
export type RuleDirection = "out" | "in";

/** `all`: every condition must hold (AND). `any`: at least one (OR). */
export type RuleJoin = "all" | "any";

/**
 * One test a row is put to. A text condition holds one or more values and
 * holds when any of them fits ("contains Aroma, Cofix or Landwer"). Text
 * compares without case and with whitespace runs collapsed. An amount
 * condition reads the absolute amount, bounds inclusive, at least one set.
 */
export type RuleCondition =
  | { kind: "text"; field: RuleMatchField; mode: RuleMatchMode; values: string[] }
  | { kind: "account"; accountId: number }
  | { kind: "amount"; min: Agorot | null; max: Agorot | null }
  | { kind: "direction"; direction: RuleDirection };

/**
 * A rule as the window writes it: conditions joined by `join`, and at least
 * one action. For each action the first enabled matching rule wins, and a
 * field the user set is never changed (spec 13 changed this shape).
 */
export interface RuleInput {
  name: string;
  enabled: boolean;
  join: RuleJoin;
  /** 1 to 20. Each text value at most 200 characters, at most 200 values; a `regex` value must compile. */
  conditions: RuleCondition[];
  setCategoryId: number | null;
  /** true excludes the row, false counts it (and stops later exclude rules). */
  setExcluded: boolean | null;
}

export interface Rule extends RuleInput {
  id: number;
  /** Order of evaluation, 1 first. */
  position: number;
  /**
   * spec 21, only on `rules:list`: rows this rule fits whose category or
   * exclusion a higher rule decides, one entry per action that has any.
   * Absent when there are none.
   */
  overlaps?: RuleOverlap[];
  /**
   * spec 41, only on `rules:list`: the lower rules this one contradicts and
   * wins over (different category, or ignore against count). Absent when none.
   */
  overrides?: RuleHint;
}

/** spec 41: the other rules a hint is about, by name in rule order, and on how many rows. */
export interface RuleHint {
  names: string[];
  rows: number;
}

/** spec 43: what `rules:delete` answers, and `rules:restore` takes back to undo it exactly. */
export interface DeletedRule {
  /** The rule as it was, with its position. */
  rule: Rule;
  /** Rows the rule never matched (spec 35). */
  exceptions: number[];
  /** Rule links a run would not give back: on rows in Trash or with a field the user set. */
  links: { transactionId: number; ruleId: number }[];
}

/** First match wins per action, so a rule can lose its category rows but not its exclude rows. */
export interface RuleOverlap {
  action: "category" | "exclude";
  /** Rows this rule fits where a higher rule sets this action. */
  count: number;
  /** The higher rule that decides all of them, or null when several do. */
  winnerId: number | null;
  /** spec 41: names of the higher rules that decide them, in rule order. */
  winnerNames?: string[];
}

/** What `rules:preview` takes: the rule as typed, and the saved rule it edits, if any. */
export type RulePreviewArgs = RuleInput & {
  /** spec 21: rules above this one count as higher. Absent for a new rule, which goes on top (spec 41). */
  ruleId?: number;
};

export interface RulePreview {
  /** Rows whose text, account, amount and direction match today. */
  matches: number;
  /** Up to 500 of them, newest first: the rows the editor lists with tick boxes (spec 35). */
  sample: TransactionRow[];
  /**
   * Matching rows the user sorted by hand outside the rule's category and
   * everything under it (spec 34), newest first, every one (spec 13). Empty
   * when the rule sets no category. The rule leaves them alone unless the save names them.
   */
  handSet: TransactionRow[];
  /** spec 21: matching rows where a higher rule decides what this rule would set. */
  decidedHigher?: number;
  /** spec 35: matching rows past the 500 listed in `sample`. */
  more: number;
  /**
   * spec 35: ids of the rows in `sample` that are exceptions of the rule
   * being edited (`ruleId`): it never matches them. Empty for a new rule.
   */
  exceptions: number[];
  /**
   * Wave 14 review: ids of rows in `sample` the rule would not change, shown
   * without a tick box and left out of the count. `alreadyHere`: the user
   * sorted them into the rule's category or one inside it. `higherRule`:
   * higher rules decide all the rule would set. Never one of its exceptions.
   */
  alreadyHere: number[];
  higherRule: number[];
  /** spec 41: the same, for an ignore (or always count) rule over a row the user ignored or counted by hand. */
  setByYou?: number[];
  /** spec 41: names of the higher rules behind `decidedHigher`, in rule order. */
  higherNames?: string[];
  /** spec 41: per lower rule this one contradicts and wins over, on how many matching rows. */
  overrides?: { name: string; rows: number }[];
}

// ---- Rules v2 (spec 13) ----

/** What saving a rule did. */
export interface RuleSaved {
  rule: Rule;
  /** Rows this rule sorts now (sets their category or exclusion). */
  applied: number;
  /** Rows whose category, exclusion or rule changed with this save. */
  changed: number;
}

/** What "Apply now" did. */
export interface RulesApplied {
  /** Rows whose category, exclusion or rule changed. */
  changed: number;
  /** Rows the rules sort, all together, after the run. */
  sorted: number;
}

/**
 * A category's known places: the names in its list rules. A list rule is an
 * enabled rule with exactly one condition, a text condition on the
 * description that is not a pattern, and one action: set this category.
 */
export interface KnownPlaces {
  categoryId: number;
  /** Every name, in rule order then list order, repeats (ignoring case) removed. */
  names: string[];
  /** The list rules they come from, in rule order. New names go to the first. */
  ruleIds: number[];
}

export interface KnownPlaceAdded {
  /** The list rule that holds the name. */
  ruleId: number;
  /** True when the category had no list rule and one was made. */
  created: boolean;
  /** False when the name was already on the list. */
  added: boolean;
  /** Rows whose category, exclusion or rule changed. */
  changed: number;
}

/** One starter list the Rules page can offer (never added without the user). */
export interface StarterList {
  /** Stable key, e.g. "supermarkets"; the window names it. */
  key: string;
  categoryId: number;
  /** The names that would be added: those no list rule has yet. */
  names: string[];
  /** Rows this list would sort if added with the others offered. */
  sorts: number;
}

export interface StarterPreview {
  /** Lists for seeded categories the user has not renamed or removed. */
  lists: StarterList[];
  /** Rows all offered lists would sort together. */
  sorts: number;
}

export interface StartersAdded {
  /** List rules made or extended. */
  rules: number;
  /** Rows whose category, exclusion or rule changed. */
  changed: number;
}

export type ExcludedSource = "user" | "rule";

/** A row's exclusion and who set it, so Undo can put both back. */
export interface ExclusionState {
  id: number;
  excluded: boolean;
  excludedSource: ExcludedSource | null;
}

/** A bank line's card-bill state and who set it, so Undo can put it back exactly (spec 44 A). */
export interface CardBillState {
  id: number;
  internal: boolean;
  internalByUser: boolean;
  possibleCardBill: boolean;
  cardBillAccountId: number | null;
  cardBillStyle: CardMode | null;
  cardBillTxnId: number | null;
  cardBillDate: IsoDate | null;
}

// ---- Money flow (spec 14) ----

/**
 * - income: an income category (top level; null is uncategorized income)
 * - refund: a spending category refunded more than spent this month
 * - from_savings: money taken back out of savings (a net transfer in)
 * - beyond_income: spending and transfers beyond what came in (spec 16)
 * - hub: everything that came in, in the middle
 * - spending: a top-level spending category (null is uncategorized)
 * - transfer: a top-level transfer category, net moved out
 * - left: what stayed after spending and transfers
 * - group: a spending group's total, on the left of its drill-down (spec 16)
 */
export type MoneyFlowNodeKind =
  | "income"
  | "refund"
  | "from_savings"
  | "beyond_income"
  | "hub"
  | "spending"
  | "transfer"
  | "left"
  | "group";

export interface MoneyFlowNode {
  kind: MoneyFlowNodeKind;
  categoryId: number | null;
  /** Positive. The hub holds the sum of the left side, which equals the right. */
  amount: Agorot;
}

/** `source` and `target` index into `nodes`. Every link touches the hub. */
export interface MoneyFlowLink {
  source: number;
  target: number;
  amount: Agorot;
}

/** Where a month's money came from and where it went. Empty when nothing moved. */
export interface MoneyFlow {
  month: IsoMonth;
  income: Agorot;
  /** Same as `MonthSummary.spending`. */
  spending: Agorot;
  /** Same as `MonthSummary.transfers`. */
  transfers: Agorot;
  /** Spending plus transfers minus income, when positive; else 0 (spec 16). */
  shortfall: Agorot;
  nodes: MoneyFlowNode[];
  links: MoneyFlowLink[];
}

// ---- Categories editor, money accounts, settings (spec 15) ----

/** A new category. `parentId` null makes a top-level (meta) category. */
export interface CategoryInput {
  name: string;
  kind: CategoryKind;
  parentId: number | null;
  emoji: string | null;
  /** `#RRGGBB`. */
  color: string | null;
}

/** Fields left out stay as they are. The kind never changes after creation. */
export interface CategoryPatch {
  name?: string;
  emoji?: string | null;
  color?: string | null;
  parentId?: number | null;
}

/**
 * Why core refused a category change. Fixed codes; the window turns them
 * into friendly text. The three-level and same-kind rules are the database's.
 */
export type CategoryProblem =
  | "name_taken"
  | "parent_other_kind"
  | "has_children"
  | "in_use"
  | "target_other_kind"
  /** The category, with everything under it, would go below level 3 (spec 34). */
  | "too_deep"
  /** The new parent is the category's own subcategory (spec 34). */
  | "parent_is_descendant";

export type CategoryChange = { ok: true; category: Category } | { ok: false; problem: CategoryProblem };

/** Deleting: `moved` rows and rules went to `moveTo` first. */
export type CategoryDeleteResult =
  | { ok: true; movedRows: number; movedRules: number }
  | { ok: false; problem: CategoryProblem };

/** Every setting the app keeps in its database, with its value type. */
export interface AppSettings {
  /** Providers the user added in the picker that may have no money accounts yet. */
  addedProviders: ProviderId[];
  /** How far back a sync downloads (spec 23). */
  syncFrom: SyncFrom;
  /** What Home's month curves compare with, kept per profile (spec 26). */
  homeCurveCompare: HomeCurveCompare;
  /** The categories Home's category curves draw (null: uncategorized); empty is the top 5 (spec 26, F61). */
  homeCurveCategories: (number | null)[];
  /** The month's total budget in agorot, or null for none (spec 37). */
  budgetTotal: Agorot | null;
}

/** The dashed line on Home's month curves: last month or the average month. */
export type HomeCurveCompare = "previous" | "average";

export type SettingKey = keyof AppSettings;
export type SettingEntry = { [K in SettingKey]: { key: K; value: AppSettings[K] } }[SettingKey];

// ---- Time periods (spec 16) ----

/** Any stretch of days, both ends included. */
export interface DateRange {
  from: IsoDate;
  to: IsoDate;
}

/** How a period's series is cut: by day up to 62 days, by week up to a year, by month beyond. */
export type SeriesBucket = "day" | "week" | "month";

/** One bucket of a series: its days, and spending from the period's start through its end. */
export interface SeriesPoint {
  from: IsoDate;
  to: IsoDate;
  amount: Agorot;
}

/**
 * The period before, for comparison: the same number of whole months when
 * the period is whole months, else the same number of days just before.
 */
export interface PreviousPeriod extends DateRange {
  spending: Agorot;
  /** Spent by the same point of the previous period; all of it when the period is over. */
  sameTime: Agorot;
  /** Always full length. */
  series: SeriesPoint[];
}

/** Like `MonthSummary` for any range, with the same rules. */
export interface PeriodSummary extends DateRange {
  income: Agorot;
  spending: Agorot;
  transfers: Agorot;
  needsReview: number;
  byCategory: { categoryId: number | null; amount: Agorot; count: number }[];
  byParent: { categoryId: number | null; amount: Agorot; count: number }[];
  /** Each category's spending with everything under it (spec 34); no uncategorized line. */
  spendingUnder: { categoryId: number; amount: Agorot; count: number }[];
  bucket: SeriesBucket;
  /** Cumulative spending per bucket, stopping at today's bucket. */
  series: SeriesPoint[];
  /** True when today falls inside the range. */
  inProgress: boolean;
  previous: PreviousPeriod;
  /**
   * Income minus all spending; negative when spending outran income. Money
   * moved to savings is not taken off (owner, 2026-12-06): it shows on its own.
   */
  left: Agorot;
  /** This period's spending against the period before by the same point. */
  comparison: SpendingComparison;
  /** The average month's curve (spec 26); null for other periods or without enough history. */
  average?: AverageCurve | null;
  /** Spending by top-level category, ready for Home's donut (spec 44). */
  donut: Donut;
}

/** A group's money in a chart (spec 44); null is uncategorized, below zero is money back. */
export interface GroupAmount {
  categoryId: number | null;
  amount: Agorot;
}

/** Home's donut, ready to draw (spec 44). */
export interface Donut {
  /** The list: every top-level group, largest first, money back last. They add up to `spending`. */
  groups: GroupAmount[];
  /** The ring's own slices: groups above zero, without those folded into `other`. */
  ring: GroupAmount[];
  /** The ring's small groups together; null when none are folded. */
  other: { categoryIds: (number | null)[]; amount: Agorot } | null;
  /** Everything the ring draws, for shares. More than `spending` when there is money back. */
  ringTotal: Agorot;
}

/** One month's bar, ready to draw (spec 44). */
export interface TrendBar {
  /** The amounts to stack, all above zero. */
  parts: GroupAmount[];
  /** The smaller groups together, 0 when none. */
  other: Agorot;
  /** `parts` and `other` together, for shares. */
  drawn: Agorot;
  /** Money back: where refunds beat spending this month. Never drawn as a bar. */
  back: GroupAmount[];
}

/**
 * The months an average month is taken over (spec 26): the full calendar
 * months of the chart's 12-month window, without this month and months
 * before the profile's first transaction. Always at least 2.
 */
export interface AverageMonths {
  from: IsoMonth;
  to: IsoMonth;
  count: number;
}

/** The average month's spending, rounded to whole agorot. */
export interface MonthAverage extends AverageMonths {
  amount: Agorot;
}

/**
 * The average month's cumulative spending per day of the period's month. A
 * shorter month adds its month-end total; the last point is always the
 * average month's whole spending.
 */
export interface AverageCurve extends AverageMonths {
  series: SeriesPoint[];
}

/** The month-by-month bars with their average month (spec 26). */
export interface PeriodTrend {
  points: TrendPoint[];
  /** Null with fewer than 2 average months. */
  average: MonthAverage | null;
  /**
   * All spending's series (spec 44): the biggest top-level groups, and every
   * group with money back in some month. Empty with chosen categories.
   */
  groups: (number | null)[];
  /** True when smaller groups are folded into each bar's `other`. */
  hasOther: boolean;
  /** One per point, in the same order; with chosen categories, from their `parts`. */
  bars: TrendBar[];
}

/** How this period's spending compares with the period before (Home's hero). */
export interface SpendingComparison {
  /** Spent in the period before by the same point (`previous.sameTime`). */
  base: Agorot;
  /** `spending - base`: positive when more was spent this time. */
  change: Agorot;
  /** True when the change is under 2% of the base: "about the same". */
  aboutSame: boolean;
}

/** Money left this calendar month in Israel time, whatever period Home shows (spec 22). */
export interface ThisMonth {
  month: IsoMonth;
  today: IsoDate;
  income: Agorot;
  spending: Agorot;
  /** Net money moved to savings or investments this month (positive: moved out). */
  transfers: Agorot;
  /** Income minus spending minus savings moves; negative when they outran income. */
  left: Agorot;
  /** From today to the month's last day, today included. */
  daysLeft: number;
  /** `left / daysLeft` rounded down to whole shekels; null when nothing is left. */
  perDay: Agorot | null;
}

/** `MoneyFlow` for any range. */
export type PeriodFlow = Omit<MoneyFlow, "month"> & DateRange;

/**
 * One spending category opened up one level (spec 34): its total (a `group`
 * node) on the left, its direct children (`spending`, each with everything
 * under it, and the category's own id for rows set on it) on the right. A
 * child refunded beyond its spending is a `refund` node on the left, and then
 * a `hub` sits in the middle.
 */
export interface GroupFlow extends DateRange {
  categoryId: number;
  /** Same as this group's node in the period's flow. */
  total: Agorot;
  nodes: MoneyFlowNode[];
  links: MoneyFlowLink[];
}

/** A category's cumulative spending through a period and the one before. */
export interface PeriodCurve {
  categoryId: number | null;
  bucket: SeriesBucket;
  series: SeriesPoint[];
  previous: SeriesPoint[];
  /** The average month per day, same category and filter (spec 26); null for other periods or without enough history. */
  average?: AverageCurve | null;
}

/** Chosen categories added up into one curve, each row counted once (spec 38). */
export interface SummedCurve {
  categoryIds: (number | null)[];
  bucket: SeriesBucket;
  series: SeriesPoint[];
  previous: SeriesPoint[];
  average?: AverageCurve | null;
}

// ---- Cash wallet and rows by hand (spec 20) ----

/** Where a row came from: a bank download, typed in by the user, or a bank's own file (spec 72). */
export type TxnSource = "sync" | "manual" | "file";

/**
 * A row the user types into the cash wallet. `amount` is signed agorot,
 * never 0 (negative is money out). `description` 1 to 200 characters after
 * trimming; `note` at most 500, empty means none.
 */
export interface ManualTransactionInput {
  date: IsoDate;
  amount: Agorot;
  description: string;
  categoryId: number | null;
  note: string | null;
}

/** The profile's one cash wallet. It never syncs. */
export interface CashWallet {
  id: number;
  /** Its rows, trashed ones left out. */
  rowCount: number;
}

// ---- spec 24: balance check ----

/**
 * Does a money account's balance agree with CoinLeak's rows? Compares the
 * two newest balances the bank sent with the rows booked between them.
 * `unknown` when there is nothing to compare: a card (`card`), a bank that
 * never sent a balance (`no_balance`), or one balance so far (`one_balance`).
 */
export interface BalanceCheck {
  accountId: number;
  /** The newest balance the bank sent, or null if none yet. */
  balance: Agorot | null;
  /** When that balance was taken, ISO UTC. */
  asOf: string | null;
  status: "matches" | "gap" | "unknown";
  unknownReason: "card" | "no_balance" | "one_balance" | null;
  /** The days compared, both included: the older balance's day (Israel time)
   *  to the newer one's. Null when unknown. */
  window: DateRange | null;
  /** Rows counted in the window. */
  rowCount: number;
  /** The bank's change minus the rows' sum. Positive means the bank shows
   *  more money than the rows explain. 0 unless `gap`. */
  gap: Agorot;
}

// ---- spec 23: how far back a sync goes ----

/** "max": as far back as each bank allows. Otherwise the first day to download. */
export type SyncFrom = "max" | IsoDate;

/** One provider's download range today. */
export interface SyncRange {
  provider: ProviderId;
  /** How far back the bank lets us go, in whole months. */
  limitMonths: number;
  /** The first day the next sync asks for: the later of `syncFrom` and the bank's limit. */
  from: IsoDate;
  /** The first day the next quick sync asks for (spec 32), or null when it would be a full one. */
  quickFrom?: IsoDate | null;
  /** When its last good sync was saved, also one that brought no account (spec 64). Null before the first. */
  lastSyncedAt: string | null;
}

// ---- spec 27: budgets ----

/** One budgeted spending category. A group's spent includes its subcategories. */
export interface BudgetLine {
  categoryId: number;
  monthlyBudget: Agorot;
  /** Spending inside the chosen month only. */
  spentMonth: Agorot;
  /** `monthlyBudget / 4`, rounded down to whole agorot. */
  weeklyBudget: Agorot;
  /** Spending in `BudgetStatus.week`, all seven days, even outside the month. */
  spentWeek: Agorot;
}

export interface BudgetStatus {
  month: IsoMonth;
  /** Sunday to Saturday: the week holding today, or the month's last week for any other month. */
  week: DateRange;
  /** True when `month` is the month today is in. */
  currentMonth: boolean;
  /** Every category with a budget, in category list order. */
  lines: BudgetLine[];
}

/**
 * One month of "Saved or overspent" (spec 30): income minus spending over
 * the whole calendar month. Money moved to savings is not in `net`; it is
 * reported in `transfers` (positive: moved out to savings).
 */
export interface MonthNet {
  month: IsoMonth;
  income: Agorot;
  spending: Agorot;
  transfers: Agorot;
  /** `income - spending`; negative when the month was overspent. */
  net: Agorot;
  /** True for the current month, which is not over yet. */
  partial: boolean;
}

/** Saved or overspent's bars and their average line (`amount` is the average net). */
export interface MonthlyNet {
  months: MonthNet[];
  /** Null with fewer than 2 full months. */
  average: MonthAverage | null;
}

// ---- spec 32: quick sync ----

/** quick: from the last sync minus 60 days. full: as far back as `syncFrom` and the bank allow. */
export type SyncMode = "quick" | "full";

/** What one sync downloads, for the progress text. */
export interface SyncScope {
  mode: SyncMode;
  /** Quick: about how many months back. Null for a full sync. */
  months: number | null;
  /** The first day asked for. Null when a full sync takes all the bank allows. */
  from: IsoDate | null;
}

// ---- spec 37: budgets page (F73) ----

/** A monthly average over the last full months before this month (at most 3). */
export interface BudgetAverage {
  /** The first and last month it is taken over. */
  from: IsoMonth;
  to: IsoMonth;
  /** How many months: 1 to 3, fewer when the history is shorter. */
  count: number;
  amount: Agorot;
}

/** One spending category on the Budgets page, in tree order. */
export interface BudgetPlanLine {
  categoryId: number;
  /** 1 for a top-level category, up to 3 (spec 34). */
  depth: number;
  budget: Agorot | null;
  /** `budget / 4`, rounded down to whole agorot (spec 27); null with no budget. */
  weekly: Agorot | null;
  /** Its average month in whole shekels, everything under it included, over `BudgetPlan.averageSpending`'s months. Null with none. */
  usual: Agorot | null;
  /** Spent in the chosen month, everything under it included. */
  spent: Agorot;
  /** The sum of the nearest budgeted categories under it; 0 with none. */
  inside: Agorot;
  /** `budget - inside`: what is not yet split inside it, negative when the budgets inside are over. Null with no budget. */
  leftInside: Agorot | null;
  /**
   * The most its budget may be: its nearest budgeted parent's budget minus
   * that parent's other budgeted children, or the total minus the other top
   * budgets. Null when nothing above limits it.
   */
  room: Agorot | null;
}

/** Everything the Budgets page shows. Budgets are standing monthly amounts; only `spent` follows the month. */
export interface BudgetPlan {
  month: IsoMonth;
  /** The month's total budget, or null when none is set. */
  total: Agorot | null;
  /** The sum of the top budgets: budgets with no budgeted category above them. */
  split: Agorot;
  /** `total - split`, or null with no total. */
  left: Agorot | null;
  /** Over the last full months before this month (at most 3), in whole shekels; null with no history. */
  averageIncome: BudgetAverage | null;
  averageSpending: BudgetAverage | null;
  lines: BudgetPlanLine[];
}

/** One amount `raiseParents` would raise: a budgeted parent, or the total (`categoryId` null). */
export interface BudgetRaise {
  categoryId: number | null;
  to: Agorot;
}

/**
 * Why core refused a budget or the total. Fixed codes with their numbers;
 * the window words them.
 * - `over_parent`: the nearest budgeted parent has only `room` left for it.
 * - `over_total`: the total has only `room` left for it.
 *   Both list the `raises` that `raiseParents` would make, nearest first.
 * - `under_children`: the budgeted categories under it already add up to `inside`.
 * - `under_split`: the top budgets already add up to `split`.
 */
export type BudgetProblem =
  | { code: "over_parent"; parentId: number; room: Agorot; raises: BudgetRaise[] }
  | { code: "over_total"; room: Agorot; raises: BudgetRaise[] }
  | { code: "under_children"; inside: Agorot }
  | { code: "under_split"; split: Agorot };

export type BudgetChange = { ok: true } | { ok: false; problem: BudgetProblem };

// ---- spec 39: saved files (F56) ----

/** A file main saved where the user chose: its name only, never the folder. */
export interface FileSaved {
  fileName: string;
  /** Transactions in the file (Trash not counted). */
  transactions: number;
}

// ---- spec 41 B, 46 A: a new file from another, choose what to keep (F93, F99) ----

/** The parts of another file a new one takes over. Rules need categories. */
export interface RestoreKeep {
  /** With their accounts, notes and balances. */
  transactions: boolean;
  /** With the budgets. Left out, the new file gets the default categories. */
  categories: boolean;
  /** With their exceptions. */
  rules: boolean;
}

/** What came over: counts after trimming (Trash not counted), null for a part left out. */
export interface RestoreCounts {
  transactions: number | null;
  rules: number | null;
  categories: boolean;
  /** Rows that lost their category; null when categories came over or transactions did not. */
  uncategorized: number | null;
}

// ---- spec 56: CoinLeak files ----

/** Whether the open file holds every change: `unsaved` is about to be written, `failed` could not be. */
export type SaveState = "saved" | "unsaved" | "failed";

export interface OpenFile {
  /** The file's name without `.coinleak`; empty for the demo. */
  name: string;
  /** The demo: made-up data with no file, and no sync. */
  demo: boolean;
  save: SaveState;
  /** The file was changed on another computer while this one had unsaved changes. */
  conflict: boolean;
}

export interface RecentFile {
  name: string;
  /** Its folder, to tell files with one name apart. Shown, never sent back. */
  folder: string;
  /** Not there now: moved, deleted or not synced down yet. */
  missing: boolean;
}

/** Spec 57: a profile from before CoinLeak files, not saved as a file yet. */
export interface OldProfile {
  id: string;
  name: string;
  /** Trash not counted; null when its database cannot be read. */
  transactions: number | null;
}

/** Said once, until the window dismisses it. */
export type FileNotice =
  /** Data from before was saved as this file, and it is open. */
  | { kind: "savedAs"; name: string }
  /** Another computer's version was loaded. */
  | { kind: "updated" }
  /** This computer's version was saved next to the file under this name. */
  | { kind: "keptCopy"; name: string }
  /** A new file made from another one, and what came over. */
  | { kind: "created"; brought: RestoreCounts }
  | { kind: "openFailed"; code: ErrorCode };

export interface FileState {
  /** Null on the start screen. */
  open: OpenFile | null;
  /** Most recent first. */
  recent: RecentFile[];
  /** Spec 57: offered on the start screen until each is saved. */
  oldProfiles: OldProfile[];
  notices: FileNotice[];
}

// ---- spec 47: troubleshooting log and report (F101) ----

/** The pages a window failure can name in the log. Anything else is logged as "other". */
export const ROUTE_NAMES = ["home", "transactions", "categories", "rules", "accounts", "splitwise", "trash", "settings", "welcome", "other"] as const;
export type RouteName = (typeof ROUTE_NAMES)[number];

/** How the window failed: a screen crashed while drawing, an uncaught error, a promise nobody caught. */
export const WINDOW_FAILURES = ["render", "error", "rejection"] as const;
export type WindowFailure = (typeof WINDOW_FAILURES)[number];

/** The report, exactly as it will be copied or saved. */
export interface TroubleshootingReport {
  text: string;
}

/** A report main saved where the user chose: its name only, never the folder. */
export interface ReportSaved {
  fileName: string;
}

// ---- spec 51: in-app updates (F108) ----

/** A version the updater may show or log: three plain numbers, never text from the network. */
export const UPDATE_VERSION = /^\d+\.\d+\.\d+$/;

/** Spec 69: the version "What's new" is about. Leave it alone in a version with nothing to tell. */
export const NEWS_VERSION = "0.3.0";

/** Where the update stands. `unsupported`: dev runs and anything but the installed Windows app. */
export type UpdateState =
  | { kind: "unsupported" }
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "upToDate" }
  | { kind: "available"; version: string }
  | { kind: "downloading"; percent: number }
  | { kind: "ready"; version: string }
  | { kind: "failed" };

// ---- spec 58: install and uninstall ----

/** Why install did nothing: a file CoinLeak did not write is in its place, or the launcher folder is outside home. */
export type InstallProblem = "target_taken" | "outside_home";

export interface InstallResult {
  problem: InstallProblem | null;
  /** The app is about to start again from its new place. */
  restarting: boolean;
}

/** `unsaved`: deleting the working copies would lose changes that never reached their file. */
export interface UninstallResult {
  problem: "unsaved" | null;
}

/** What this run can offer. `none`: nothing to install or uninstall here. */
export type InstallState =
  | { kind: "none" | "dev" | "windows" }
  | {
      kind: "appImage";
      installed: boolean;
      /** The first run of this file: the window asks once. */
      ask: boolean;
      /** Exactly what uninstall removes, with `~` for the home folder. */
      remove: { app: string[]; entry: string[]; icons: string[]; fileType: string[] };
      /** What "also delete settings and working copies" removes. */
      dataFolders: string[];
      /** Where the recent CoinLeak files are. They stay. */
      fileFolders: string[];
    };

// ---- Shared expenses from Splitwise (spec 65) ----

/** What a transaction row says about the expense behind it. Amounts in hundredths of `currency`. */
export interface SharedRowInfo {
  group: string;
  kind: "expense" | "payment";
  currency: string;
  /** The whole bill. */
  cost: number;
  /** What the user paid minus their share: above zero, others owe them. */
  net: number;
  /** What the user paid of it; null when several people paid, since the file does not say. */
  paid: number | null;
  /** The user's part; null when it is not known. */
  share: number | null;
  /** For an expense the user paid: CoinLeak has the payment, so what the others owe comes off. Null for any other row. */
  tracked: boolean | null;
  /** The user paid it before the synced history starts, so it counts as nothing. */
  beforeHistory: boolean;
  /** Null for a settle-up, and for a row imported before names were kept. */
  who: SharedWho | null;
}

/** One person's part of an expense, in hundredths; null when the file does not say. */
export interface SharedPart {
  /** Null is the user. */
  name: string | null;
  amount: number | null;
}

/** Who paid an expense, and what part of it was for each. */
export interface SharedWho {
  paid: SharedPart[];
  shares: SharedPart[];
}

export interface SharedMatchInfo {
  /** The Splitwise row, for undoing the match. */
  id: number;
  group: string;
  kind: "expense" | "payment";
  description: string;
  date: IsoDate;
}

/** Someone else in a Splitwise expense; `net` is what they paid minus their share, in hundredths. */
export interface SharedPerson {
  name: string;
  net: number;
}

/** What is in a Splitwise export, before the user said which person they are. */
export interface SharedFile {
  /** The group already here that the file is of, whatever the file is called. */
  known: { name: string; me: string } | null;
  people: string[];
  /** Splitwise's categories in it, each with the category chosen before, or one of the same name. */
  categories: { name: string; categoryId: number | null }[];
  /** Currencies other than the shekel. */
  currencies: {
    currency: string;
    /** From the user's own purchases in it around those days; null with none. */
    autoRate: number | null;
  }[];
  /** The first day of the bank history; null when there is none and the user picks a day. */
  bankStart: IsoDate | null;
}

export interface SharedImportInput {
  /** The file's text. */
  text: string;
  /** One of `SharedFile.people`. */
  me: string;
  /** A new name makes a group; a known one is imported again. */
  group: string;
  /** Used only when there is no bank history. */
  startDate: IsoDate | null;
  /** Null: none, as for any new transaction. Only spending categories. */
  categories: { name: string; categoryId: number | null }[];
  /** Shekels for one unit, in ten-thousandths (4.2 is 42000). Null: not known yet. */
  rates: { currency: string; rate: number | null }[];
}

export interface SharedImportCounts {
  added: number;
  changed: number;
  removed: number;
  same: number;
  /** Left out: before `startDate`. */
  beforeStart: number;
  notInvolving: number;
  /** Foreign expenses that count as nothing until their currency has a rate. */
  waiting: number;
  /** What the new expenses the user paid take off spending: what the others owe for them. */
  comesOff: Agorot;
  /** How many those are. */
  paidByMe: number;
  /** What the new expenses others paid add to spending: the user's share of them. */
  adds: Agorot;
  /** How many those are. */
  paidByOthers: number;
  /**
   * Why Splitwise's own balance is not `comesOff - adds`: it is that plus `before` plus
   * `paybacks`. Above zero, the others owe the user. Null when the two agree, and when
   * it cannot be said in one sum: a group already here, or other currencies.
   */
  splitwise: { balance: Agorot; before: Agorot; paybacks: Agorot } | null;
  /** New ones the user paid before the synced history, which count as nothing. */
  beforeHistory: number;
  startDate: IsoDate;
  /** The same expenses are already here in another group, by this name. The import is refused. */
  alreadyIn: string | null;
  /** The file was made before the last one imported. The import is refused. */
  older: boolean;
}

export interface SharedImportResult extends SharedImportCounts {
  accountId: number;
  /** Bank lines this import found to be settle-ups, so no income or spending. */
  paybacks: number;
}

export interface SharedGroup {
  accountId: number;
  name: string;
  /** The user's own name in the export. */
  me: string;
  startDate: IsoDate;
  /** ISO UTC. */
  importedAt: string;
  rowCount: number;
  /** What its rows add to spending: the user's share of what others paid. */
  adds: Agorot;
  /** What they take off: the others' part of what the user paid. */
  comesOff: Agorot;
  currencies: {
    currency: string;
    /** Above zero: others owe the user. Hundredths of `currency`. */
    balance: number;
    /** Typed by the user; wins over `autoRate`. */
    rate: number | null;
    /** From the user's own purchases in it at the time. */
    autoRate: number | null;
    /** Expenses that wait for a rate. */
    waiting: number;
  }[];
}

/** A settle-up with no bank line yet, to pick for one. */
export interface SharedSettleUp {
  id: number;
  group: string;
  date: IsoDate;
  /** Hundredths of `currency`; above zero came in. */
  money: number;
  currency: string;
}

/** Everything the user decided about one Splitwise row, for Undo. */
export interface SharedMatchState {
  id: number;
  bankId: number | null;
  matching: "auto" | "ask" | "own";
  moneyBack: boolean;
}

// ---- spec 72: a bank's or card's own file, CSV or Excel ----

/** What a column of the file holds. */
export type ColumnRole = "date" | "description" | "amount" | "out" | "in" | "charged" | "skip";
export type DateOrder = "dmy" | "mdy";

export interface ColumnMapping {
  /** One per column, left to right. */
  columns: ColumnRole[];
  /** With an `amount` column: how money out is written there. */
  outSign: "negative" | "positive";
  dateOrder: DateOrder;
}

/** "other": a bank or card CoinLeak does not know. Its account never syncs. */
export type FileProvider = ProviderId | "other";

/** Whose rows the file holds: a money account here, or one to make. */
export type ImportTarget =
  | { accountId: number }
  /** `number`: the account number, or a card's last 4 digits. */
  | { name: string; kind: AccountKind; provider: FileProvider; number: string };

/** The file as the user gave it. The window sends its bytes, never a path. */
export interface BankFile {
  name: string;
  bytes: Uint8Array;
}

/** What is in a file, before anything is saved. */
export type BankFileRead =
  /** A Splitwise group export, which has its own import (spec 65). */
  | { kind: "splitwise" }
  | {
      kind: "table";
      /** The header row's cells, one per column. */
      header: string[];
      /** The first rows under it, as text. */
      sample: string[][];
      guess: ColumnMapping;
      /** What the user chose for a file with this header before. */
      saved: { mapping: ColumnMapping; accountId: number } | null;
    };

export interface BankFileInput extends BankFile {
  mapping: ColumnMapping;
  account: ImportTarget;
}

export interface BankFilePreview {
  /** Rows that will be added. */
  added: number;
  /** Pending rows here that the file has as completed. */
  completed: number;
  /** Rows already in the account. */
  already: number;
  unreadable: number;
  /** Line numbers in the file of the first unreadable rows. */
  unreadableRows: number[];
  /** The days of every row that could be read; null when none could. */
  from: IsoDate | null;
  to: IsoDate | null;
  /** Money out and in of the rows that will be added, both zero or more. */
  out: Agorot;
  in: Agorot;
}

export interface BankFileImported extends BankFilePreview {
  accountId: number;
  /** For Undo, until the app closes or opens another file. */
  undoId: number;
}
