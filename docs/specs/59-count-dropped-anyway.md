# Spec 59: Count a dropped charge anyway

A user report: a real card purchase arrived as pending, the card company
stopped reporting it, and no final charge ever came. CoinLeak marks such a
row "No longer reported by the bank" and does not count it. "Keep" only
hides the question for the session. Owner, 2026-12-13: add a "count anyhow"
option on right click, and still mark the row as one the bank dropped.

Read first: `AGENTS.md`, REQUIREMENTS section 4 (money model),
`src/core/ledger/flow.ts` and its test, `src/core/ledger/pending.ts`,
`src/core/ledger/ingest.ts`, `src/core/ledger/queries.ts`,
`src/core/ledger/edits.ts`, `src/core/db/migrations.ts` and the newest
migration test for the pattern, `src/renderer/src/components/transactions/`
(`row-menu-entries.ts`, `row-menu.tsx`, `transaction-row.tsx`,
`review-prompt.tsx`), `src/renderer/src/lib/review.ts`.

## Owns

`src/core/db/migrations.ts` (+ a new migration and its test),
`src/core/ledger/flow.ts`, `queries.ts`, `edits.ts`, `ingest.ts` or
`pending.ts` (only the reset below) and their tests, `src/core/db/restore.ts`
only if a column list needs the new column, additive changes to
`src/shared/types.ts`, the transactions components and `lib/review.ts`,
`src/renderer/src/strings.ts` (the `review` block and the row menu block),
the CSV export only if it lists statuses.

## Build

1. **Stored choice.** A migration adds `gone_counted INTEGER NOT NULL
   DEFAULT 0` to `transactions`. It is the user's choice: sync never sets
   it.
2. **Money model.** A row with `gone_at` set and `gone_counted = 0` stays
   `gone` (not counted), as today. With `gone_counted = 1` its flow is
   worked out as if it were not gone (spending, refund, income, excluded,
   internal, transfer by the usual rules), so it counts in every total
   like any other row. Change `flowOf`, `FlowFacts` and `FLOW_SQL`
   together; the existing test that proves TS and SQL agree must cover the
   new case.
3. **Flags.** A counted dropped row no longer gets the `gone` review flag
   (the user decided). Other flags apply as usual (for example
   uncategorized).
4. **Still marked.** `TransactionRow` gets `dropped: boolean` (true while
   `gone_at` is set, counted or not). A counted dropped row shows a quiet
   chip "Dropped by the bank, counted", hint: "The bank no longer reports
   this pending charge. You chose to count it." The not-counted chip stays
   as it is.
5. **The choice.** `TransactionPatch` gets `goneCounted?: boolean`.
   Setting it on a row that is not dropped is `BAD_REQUEST`. Works for
   several selected rows (all must be dropped).
6. **Right click** (and the row menu by keyboard): on a dropped row that is
   not counted, **Count it anyway**; on a counted one, **Don't count it**.
   A toast says "Counted" / "Not counted" with Undo. The review prompt for a
   dropped row also offers **Count it anyway** next to Keep and Delete.
7. **When the bank reports it again.** If a later download brings the row
   back (the code that clears `gone_at`), also reset `gone_counted` to 0, so
   the live row counts once by the normal rules.
8. Backups and restore keep the column (check `restore.ts` copies it).

## Tests

- flow: counted dropped rows get the normal flow; TS and SQL agree.
- totals: a counted dropped purchase is in spending; uncounted is not.
- flags: no `gone` flag once counted.
- edits: `goneCounted` on a dropped row; `BAD_REQUEST` on a normal row.
- ingest: the row coming back clears both `gone_at` and `gone_counted`.
- migration test; restore keeps the column.
- row menu entries for both states.
- A screenshot of a counted dropped row in the list (the Demo has a gone
  row) and the right-click menu on an uncounted one.

## Out of scope

Matching a dropped card charge to a bank charge automatically.
