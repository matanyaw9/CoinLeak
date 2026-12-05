# 55 "Paid with": Cash, Bit, PayBox... on any transaction (F115)

## Goal

Owner, 2026-12-06: "I want to easily also say in accounts whether it was
cash, bit, paybox, i should be able to select multiple transactions and
change them all at once to be cash or bit." Decided with the owner: a
**label**, not a move. A Bit payment is still money that left the bank
account; the row keeps its account and every total stays exactly as it
is. "Paid with" only says how it was paid. One Sonnet agent.

Read first: `AGENTS.md`, `REQUIREMENTS.md` sections 3 and 7, this spec,
`src/core/ledger/edits.ts` (`updateTransactions`), `queries.ts`
(`listTransactions`, the filter), `src/core/db/migrations/` (how a
migration and its test look; never edit an old one), the backup and
restore code (`src/core/db` and `src/main/backup.ts`: does a backup carry
every column?), `src/renderer/src/components/transactions/bulk-bar.tsx`,
`row-menu-entries.ts`, `transaction-row.tsx`, `list-view.ts` (filters and
chips), `lib/shortcuts.ts`.

**Owns:** new migration `0020_paid_with.sql` and its test, `edits.ts`,
`queries.ts`, a new `src/core/ledger/paid-with.ts` (the fixed list and the
auto-detection) with its test, `src/shared/types.ts` and `ipc.ts`
(additive only), `bulk-bar.tsx`, `row-menu-entries.ts` and their tests,
`transaction-row.tsx`, `list-view.ts` and its test, the filter UI file,
`strings.ts`, the shortcut list, backup/restore only if a backup would
drop the new column.

## Data

- Migration 0020: `transactions.paid_with TEXT` (null means not set) with
  a CHECK on the fixed list below, and `paid_with_source TEXT CHECK
  (paid_with_source IN ('user', 'auto'))`.
- **The fixed list** (`PAID_WITH` in `paid-with.ts`, ids in English,
  words in `strings.ts`): `cash`, `bit`, `paybox`, `card`, `transfer`
  (bank transfer), `standing_order`, `other`. Labels: Cash, Bit, PayBox,
  Card, Bank transfer, Standing order, Other.
- Cash rows typed in (the cash wallet) are `cash`, source `auto`.

## Automatic, visible, reversible

- At sync (after the rows are saved, where rules and card bills run), a
  bank line whose text names Bit (`BIT`, `ביט` as a word of its own, e.g.
  "העברה ב BIT") gets `bit`, PayBox (`PAYBOX`, `פייבוקס`) gets `paybox`,
  source `auto`. Only rows with no value yet or an `auto` value; a
  `user` value is never changed (AGENTS.md: user edits win). Test the
  patterns like `card-patterns.test.ts` does (a word inside another word
  does not count).
- A user choice sets source `user`. Choosing "Not set" clears both.

## In the window

- **Where it shows:** a small chip next to the account chip, for example
  "Bit", with its own small icon. `cash` on a cash-wallet row is not shown
  again (the account already says Cash). An `auto` value has a hint
  saying it was guessed from the bank's text.
- **One row:** the row menu (right click, and the keyboard menu) gets
  "Paid with" with the list and "Not set".
- **Many rows:** with rows selected, the bulk bar gets "Paid with..." with
  the same list. It sets them all at once, says how many changed, and has
  Undo like the other bulk actions.
- **Filter:** the Filter menu gets "Paid with" (any of the list, or not
  set), with its chip like the other filters, kept in the address like
  them.
- Keyboard: reachable from the row menu and the bulk bar like the other
  actions; add the bulk action to the shortcut list if the bulk bar's
  other actions have keys.

## Not in this spec

Totals, flows, charts by payment method, and rules that set "paid with".
Say in the report if one of them would be a small next step.

## Tests (vitest)

Migration (adds the columns, keeps every row, old databases get nulls);
`paid-with.ts` patterns; `updateTransactions` sets and clears it, many
ids at once, Undo; sync never overrides a `user` value; the filter; the
list's chip and filter chip (light); backup and restore keep it.

## Acceptance

`npm run check` green. Screenshots: rows with Bit and PayBox chips, the
bulk bar's "Paid with" menu open with several rows selected, the filter
chip. Report to `.claude/shots/REPORT.md`.
