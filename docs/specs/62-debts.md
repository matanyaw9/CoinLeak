# Spec 62: Debts (F58)

The owner wants a Debts page: what I owe and to whom, at what interest,
whether it is shrinking, which debt is the most urgent, and what it grows
to if left unpaid. Also money other people owe me. Entered by hand, with
dates; a bank or card transaction can be linked to a debt and changes it.
Decided with the owner (2026-12-15):

1. **Interest never changes a balance by itself.** The rate ranks the
   debts, gives the monthly cost and the "if unpaid" projection. A balance
   changes only by what the user records or links, or by "Update balance"
   (the amount from the lender's statement).
2. **Money that pays a debt is not spending, and money borrowed is not
   income**, like money moved to savings: the purchase was the spending.
3. **Money owed to me** is on the same page, a second table.

Read first: `AGENTS.md`, `REQUIREMENTS.md` sections 3, 4 and 7, this spec,
`src/core/ledger/flow.ts` and its test (TS and SQL must agree),
`src/core/ledger/period.ts` (totals) and `net.ts`, `src/core/ledger/edits.ts`,
`src/core/db/migrations.ts` and the newest migration with its test,
`src/core/db/restore.ts` and `backup.ts` (what a backup and a restore carry),
`src/main/handlers.ts`, `src/shared/ipc.ts`, `src/shared/types.ts`,
`src/renderer/src/lib/api.ts`, `lib/roving.ts` (spec 36), `lib/shortcuts.ts`,
the Categories page (a page with a table, a dialog and keyboard), the
transactions row menu (`row-menu-entries.ts`, `row-menu.tsx`) and the Home
chart cards (chart style, tooltips, `components/charts/`).

## Owns

New: migration `0022_debts.sql` and its test, `src/core/ledger/debts.ts`
with `debts.test.ts`, `src/renderer/src/pages/debts-page.tsx`,
`src/renderer/src/components/debts/` (cards, chart, tables, dialogs, history).
Changed: `src/core/db/migrations.ts`, `src/core/ledger/flow.ts`,
`queries.ts`, `edits.ts` and their tests, `src/core/ledger/index.ts`,
`restore.ts` only for the new tables and column, `src/core/demo` (a few
demo debts), `src/main/handlers.ts` and its test, `src/shared/types.ts` and
`ipc.ts` (additive, plus the new channels), `lib/api.ts`, the router and
sidebar, `lib/shortcuts.ts`, the transactions row menu files,
`transaction-row.tsx` (the chip), `components/home/net-card.tsx` (one word),
`strings.ts`.

## Data

Migration 0022:

```sql
CREATE TABLE debts (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,            -- "Bank loan", "Parents"
  who         TEXT,                      -- optional: the lender or borrower
  direction   TEXT NOT NULL CHECK (direction IN ('i_owe', 'owed_to_me')),
  rate_bp     INTEGER NOT NULL DEFAULT 0 CHECK (rate_bp BETWEEN 0 AND 100000),
  note        TEXT,
  created_at  TEXT NOT NULL
);
CREATE TABLE debt_changes (
  id          INTEGER PRIMARY KEY,
  debt_id     INTEGER NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,             -- IsoDate
  kind        TEXT NOT NULL CHECK (kind IN ('more', 'less', 'balance')),
  amount      INTEGER NOT NULL CHECK (amount >= 0),  -- agorot
  note        TEXT,
  created_at  TEXT NOT NULL
);
ALTER TABLE transactions ADD COLUMN debt_id INTEGER REFERENCES debts(id) ON DELETE SET NULL;
```

- `rate_bp`: yearly interest in basis points (5% is 500, 16.5% is 1650).
  Integers only, like money.
- A debt's **balance** is always zero or more: what is still owed, in the
  debt's direction. Changes:
  - `more`: the debt grew by `amount` (borrowed more, lent more).
  - `less`: the debt shrank by `amount` (paid back, got paid back).
  - `balance`: the balance on that date **is** `amount` (the lender's
    statement). History shows the difference it made, labeled "Interest
    and fees" when positive.
  - A new debt is saved with one `balance` change: its amount on its start
    date.
- **Linked transactions** (`transactions.debt_id`) change the balance by
  their own amount on their own date: for `i_owe`, `+amount` is borrowed
  (more), `-amount` is paid back (less); for `owed_to_me`, the opposite.
  Only rows that count somewhere: not trashed, not gone (unless counted,
  spec 59), not excluded. A linked row that is `internal` (a card bill
  line) still changes the debt.
- **Balance on a date** (`balanceOn` in `debts.ts`): take the changes and
  linked rows up to that date in date order; a `balance` change sets the
  value, the others add or subtract. On one date, `more` and `less` (and
  linked rows) come first, then `balance`. Never below zero: a payment
  bigger than the balance leaves zero, and history marks it "more than
  was owed".

## Money model

- `flowOf` and `FLOW_SQL`: a row with `debt_id` set is `transfer` (counts
  as neither spending nor income), after `trashed`, `gone`, `excluded` and
  `internal` as today. Same order in TS and SQL; extend the test that
  proves they agree.
- Saved or overspent's tooltip says "moved to savings or debts (not
  counted)" (one wording change in `strings.ts`).
- `REQUIREMENTS.md`: the lead updates section 4 (glossary and money
  model) and the milestones with this spec.

## Core (`src/core/ledger/debts.ts`)

Plain functions, all money in agorot:

- `listDebts(db, today)`: every debt with `balance`, `monthlyCost`
  (`round(balance * rate_bp / 120000)`), `lastChange` (date), `paidOff`
  (balance 0), sorted most urgent first: higher `rate_bp`, then larger
  balance, then name.
- `debtHistory(db, id)`: changes and linked rows, newest first, each with
  the balance after it, the difference a `balance` change made, and for
  linked rows the transaction id, date, account and description (for the
  link back).
- `debtSummary(db, today)`: `iOwe`, `owedToMe`, `monthlyCost` (i_owe
  only), `iOweThreeMonthsAgo` for the "since 3 months ago" note, and
  `series`: end-of-month balance per `i_owe` debt for each month from the
  first change (at most the last 24 months) through this month.
- `projection(balance, rate_bp, months)`: the balance if nothing is paid,
  compounded monthly in whole agorot (each month
  `balance += round(balance * rate_bp / 120000)`); `debtSummary` gives each
  `i_owe` debt's value at 12, 36 and 60 months.
- Saving: `saveDebt` (create with start date and amount, or edit name,
  who, rate, note; the direction is fixed after creation), `deleteDebt`
  (its linked rows lose the link, so they count again: the window says how
  many first), `addChange`, `updateChange`, `deleteChange`. Validation in
  core: names 1 to 60 characters after trim, dates real, amounts whole and
  zero or more, `rate_bp` in range; anything else is `BAD_REQUEST`.
- Linking: `TransactionPatch` gets `debtId?: number | null` (null
  unlinks), several rows at once, one Undo like other edits. Linking is a
  user decision and is never changed by sync or rules.

## IPC

`debts:list`, `debts:summary`, `debts:history`, `debts:save`,
`debts:delete`, `debts:addChange`, `debts:updateChange`,
`debts:deleteChange`. Linking goes through the existing transaction update
channel. The renderer never adds up balances.

## The Debts page (sidebar "Debts", key `D`, after Categories)

- **Cards on top:** "I owe" (total, and "↓ ₪4,000 since 3 months ago" in
  green or "↑" in red, nothing when there is no earlier data); "Owed to me"
  (total); "Interest per month" (sum of `monthlyCost`, hint: "What your
  debts cost each month at their interest rates. The balance changes only
  by what you record.").
- **Chart:** what I owe at the end of each month, one stacked colored area
  per debt, same style and tooltip as Home's charts. A tooltip names each
  debt and the total.
- **"I owe" table**, most urgent first: Debt (name, `who` under it in
  muted text), Owed, Interest (`16%`, `0%`), Costs per month, If unpaid
  (1 year, hint lists 3 and 5 years), Last change. Paid-off debts fold
  into "Paid off (n)" at the bottom, opened on click.
- **"Owed to me" table:** Who / what, Owed, Last change. No interest
  columns unless a rate is set.
- **Add a debt:** a button (and `N` on this page, listed in the shortcuts)
  opens a dialog: I owe / Owed to me, name, who (optional), amount, start
  date (dd-mm-yyyy, today by default), yearly interest in percent (up to
  two decimals, 0 by default), note.
- **A row** opens its panel or dialog: edit the fields, the history list
  (date, what happened, amount, balance after; linked rows say which
  account and open that transaction when clicked), and three buttons: Paid
  back (Got paid back), Borrowed more (Lent more), Update balance. Each
  change in history can be edited or deleted. Delete debt is at the
  bottom, with a confirm that says how many transactions lose their link.
- **Empty page:** one line on what the page is for and the Add button.
- **Keyboard:** each table is one Tab stop with arrow keys (`lib/roving.ts`),
  Enter opens a row, Esc closes, every button reachable. Add `D` and `N`
  to the shortcuts list.

## Linking from Transactions

- Row menu (right click and the keyboard menu) and the bulk bar: money out
  gets **Pays back a debt...**, money in gets **Borrowed from a debt...**;
  both list the debts (I owe first, then Owed to me), plus "New debt..."
  which opens the Add dialog and links the row to it. A linked row's menu
  has **Unlink from debt**. A toast with Undo for each.
- A linked row shows a chip with the debt's name ("Debt: Parents") where
  the category shows, and the category picker says the row is not counted
  while linked.

## Demo

The Demo file gets three debts with a few months of history (a bank loan
at 5% with monthly payments linked to demo bank rows, a credit card debt
at 16% with two Update balance changes, a 0% family loan) and one Owed to
me, so the page and the screenshots show real shapes.

## Tests (vitest)

- Migration: tables and column made, old rows untouched.
- `balanceOn`: more, less, balance on the same date in the right order;
  linked rows in both directions; trashed, excluded and gone rows do not
  count; never below zero.
- `listDebts` order and `monthlyCost` rounding; `projection` against hand
  worked numbers (₪10,000 at 16% over 12 months).
- `debtSummary`: series by month, the three-months-ago value, owed to me
  kept apart.
- Flow: a linked row is `transfer`; TS and SQL agree; totals leave it out
  of spending and income.
- Validation: each `BAD_REQUEST` case.
- `deleteDebt` unlinks rows (they count again); `updateTransactions` links
  and unlinks with Undo.
- Backup and restore keep debts, changes and links.
- Row menu entries for money in, money out and linked rows.

## Acceptance

`npm run check` green. Screenshots (light and dark) of the Debts page with
the Demo data, the Add dialog, a debt's history, and the transaction row
menu's "Pays back a debt..." list. Report to `.claude/shots/REPORT.md`.

## Not in this spec

Due dates and reminders, payoff plans ("pay this one first"), interest
added automatically, debts in other currencies, Splitwise (F95), net worth
(F67). Rules that link to a debt: say in the report if it would be a small
next step.
