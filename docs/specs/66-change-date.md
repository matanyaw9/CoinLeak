# 66: Change a transaction's date

A user report: a bill for one month was entered on the last day of another, and
must count in the month it belongs to, without coming back on the next sync.

## What the user gets

- **Change date** in the row menu of every synced transaction: bank, card and
  Splitwise. The day chosen is where the row is listed and counted, everywhere.
- The row says **Moved from 30 Sep**. **Back to 30-09-2026** in the row menu or the
  dialog puts it back, and so does Undo.
- Up to the end of this month. A later month is on no list, so the money would be hidden.
- Cash rows have their own Edit form, where the date is simply theirs.

## How

- `transactions.moved_to` holds the user's day. `date` never changes, and neither
  does the row's key (`dedup_hash`), which was made from the original date.
- `LEDGER_SQL` gives `day = COALESCE(moved_to, date)`. Lists, sums, charts and the
  CSV export go by `day`.
- Everything that compares with what the bank sent goes by `date`: finding rows
  again, settling pending rows, card bills, balance checks, the comparison with a
  new spreadsheet, and matching payments to Splitwise expenses.

## Tests

`src/core/ledger/moved.test.ts`: a bank sync, a card charge that settles with
another amount and day, and a Splitwise import again (also with a changed amount)
add nothing and leave the row where the user put it; a real purchase on the new day
is still added; totals, days and export follow; back to the original.
