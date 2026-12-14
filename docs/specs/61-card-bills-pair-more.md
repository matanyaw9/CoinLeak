# Spec 61: Card bills pair more, and say which card and why

A user report: bank lines that pay cards the user already syncs still show as
spending, so every sync shows close to twice the real spending. The user
marks them one by one with "This pays a card I track", and the question
does not even say which card. The lines:

- Name the card company (for example Cal) or say "Direct" (דיירקט), or are
  Discount's temporary line (`חיוב זמני למפתח`), with no card number.
- A debit card makes one bank line per purchase, with no shop name. A
  credit card makes one line per month.
- The user syncs several cards of the same company.

Owner, 2026-12-15: a user may also have a card they do not sync. Its bank
lines must keep counting as spending. So **never mark a line as a card bill
only because of its wording.** A line is a card bill when it pairs with
synced card rows, as today, or when the user says so.

Read first: `AGENTS.md`, REQUIREMENTS sections 4 (money model, card bills)
and 5 (pending rows), `docs/specs/32-*.md` (bills by card number),
`docs/specs/04-*.md` (the pending window), `docs/banks/discount.md`,
`docs/banks/visaCal.md`, `src/core/ledger/card-bills.ts` and its test,
`card-patterns.ts`, `queries.ts` (how `likelyCardOf` feeds the row),
`src/main/report.ts` (`cardBillLine`), and in the renderer
`components/transactions/review-prompt.tsx` and `lib/review.ts`.

## Owns

- `src/core/ledger/card-bills.ts`, `card-patterns.ts`, `queries.ts`
  (only what the card hint needs) and their tests
- `src/main/report.ts` (`cardBillLine` only) and its test
- `src/main/handlers.ts`: one new channel; `src/shared/ipc.ts`,
  `src/shared/types.ts`: additive only; `src/renderer/src/lib/api.ts`:
  additive only
- `src/renderer/src/components/transactions/review-prompt.tsx`,
  `lib/review.ts`, `src/renderer/src/strings.ts` (the `review` and
  `transactions.reason` blocks)
- `docs/banks/discount.md`, `docs/banks/visaCal.md`: what you learn

No migration. No window security file. No real bank sync. No new dependency.

## Build

### 1. Pair more lines automatically (still exact amounts)

Every pairing stays one-to-one and exact to the agora. Only the windows and
the grouping change.

1. **Debit window.** A per-purchase line pairs with one card row of the
   same amount when either of that row's days is within
   `DEBIT_WINDOW_DAYS = 7` of the line (today 3; weekends and holidays
   push the bank line later). The nearest pairing still wins
   (`strongestFirst`). Credit cycles keep `MATCH_WINDOW_DAYS = 3`.
2. **One bill for several cards.** A credit-style line naming a company
   (no card number) may pay the sum of one billing day across **all** the
   synced cards of that company together, when no single card's day
   matches. Exact sum, within `MATCH_WINDOW_DAYS`. It consumes all those
   rows, and `card_bill_account_id` is the card with the largest share of
   that sum (lowest id on a tie), so the row still says "Pays Cal ··1234".
   A line that names no company does not do this.
3. **Pending card rows.** Check that a card row that is still pending (no
   processed date yet) can pair as a debit row, and that when it later
   goes final under a new id (the pending one going gone), the bank line
   moves to the final row on the next run. Add a test for that sequence
   with Discount's temporary line and with a plain Direct line.
4. **Temporary line and its final line.** When Discount's temporary line
   and the final line for the same purchase are both present, only one can
   take the card row. The other one must not count twice: if the temporary
   line has a twin (same amount, money out, a card line, within
   `DEBIT_WINDOW_DAYS`) that took a card row, the temporary line is
   `internal` too and pays the same card, with no row consumed. Test both
   orders of arrival.

### 2. Say which card, and why it did not pair

For a "Card bill?" line, core works out:

- **Candidates:** the synced cards the line can pay (`eligibleCards`),
  nearest first: a card with a same-amount row nearest in days, then the
  others by id.
- **Reason**, one code, for the window:
  - `same_amount_far`: a candidate card has a row of the same amount, but
    `n` days away (give `n`, the smallest).
  - `same_amount_taken`: the same-amount row already pays another bank line.
  - `bill_day_differs`: credit style: the nearest billing day of a
    candidate adds up to a different sum (give the gap in agorot).
  - `no_purchase`: no candidate card has anything that fits. Most likely a
    card that is not synced here.
  - `no_card`: no synced card of the company the line names.

Add both to `TransactionRow` (additive). `likelyCardOf` keeps working for
the single-card case; the candidates replace its guess when there are
several.

In the review strip (`CardBillPrompt`):

- The title names the card when there is one likely card, as today. With
  several candidates, it names the company: "Is this a Cal card bill?".
- The body gives the reason in plain words, for example "A Cal ··1234
  charge of the same amount is 5 days away." or "No synced card has a
  charge like this. If it pays a card you do not sync, it is spending."
- **"This pays a card I track"** asks which card when there are several
  candidates: a small list (the candidates, nearest first, as "Cal ··1234"),
  keyboard friendly (arrow keys, Enter, Esc; use `lib/roving.ts`). Picking
  one marks the line `internal_by_user` **and** stores that card in
  `card_bill_account_id`, so the row reads "Pays Cal ··1234". One
  candidate: no list, it just uses that card. New core function
  `setCardBillByUser(db, id, accountId)` (checks the account is a card,
  rematches, returns the `before` state like `setInternalByUser` so Undo
  works with `restoreInternal`) and one IPC channel for it.

### 3. Report counts

Extend `cardBillLine` in the troubleshooting report with counts only, no
amounts or text: how many "Card bill?" lines per reason code, and how
many lines the user marked by hand as card bills (`internal_by_user = 1`
and `internal = 1`). Example:
`Card bills: 40 matched, 12 card bill? (far 7, taken 1, bill day 2, no purchase 2, no card 0), 30 marked by hand, 6 cards synced`.

### 4. Fix the rows already in a file, once

Owner, 2026-12-15: the new matching must also fix the rows already in an
existing `.coinleak` file, once, not as extra work on every sync.

- `CARD_BILL_MATCHER_VERSION = 2` in `card-bills.ts`, stored under a new
  key `cardBillMatcherVersion` in the `settings` table (`core/settings.ts`;
  a missing key reads as 1).
- New core function `upgradeCardBills(db)`: when the stored version is
  below the current one, in one transaction:
  1. **Hand-marked lines the new rules would pair.** A bank line with
     `internal_by_user = 1`, `internal = 1` and `card_bill_account_id`
     NULL (the user said "This pays a card I track" without a card) goes
     back to the matcher only if the matcher, with it unprotected, pairs it
     with a card. Then it keeps `internal = 1` and gains its card. A line
     the matcher would not pair stays exactly as the user left it. A line
     the user marked as spending (`internal = 0`) is never touched.
  2. `applyCardBills(db)` for everything else.
  3. Store the new version. Log `card_bills upgraded matched= flagged=
     handed_back=` (counts only).
- Call it right after a file or profile is opened in main (where
  `openDatabase` is called for a working file in `src/main/documents.ts`,
  and the profile open path), before the window reads any rows. Add
  `src/main/documents.ts` (that call only), `src/core/settings.ts` (the
  key only) and `src/main/log.ts` (the event only) to Owns.
- A second open does nothing (version already stored). Totals never go
  up from the upgrade: it only marks lines as card bills, never unmarks.

## Tests

- Core: each rule in Build 1 with synthetic data, both directions where it
  applies; a 5-day-late Direct line pairs; an 8-day-late one does not; a
  company line paying two Cal cards' shared billing day pairs and consumes
  both; a generic line ("כרטיס אשראי") does not do the multi-card sum; a
  line with no fitting rows stays "Card bill?" (the unsynced-card case);
  the temporary-line twin in both orders; pending then final.
- Every reason code, and the candidate order.
- `upgradeCardBills`: an old-style file (version key missing) with
  flagged lines and hand-marked card-less lines the new rules pair: after
  the upgrade they are paired, a hand-marked line the rules cannot pair is
  untouched, a line marked as spending is untouched, total spending never
  rises, and a second run changes nothing.
- `setCardBillByUser`: sets the card, Undo restores, a non-card account id
  is rejected.
- Report line: counts by reason, no amounts or text in it.
- Renderer: the strip with one candidate, several candidates (the list,
  keyboard), and each reason's wording. Screenshots of the strip in light
  and dark.
- The existing card-bill tests keep passing unchanged, except where a
  wider debit window changes an expected result on purpose (say which).

## Out of scope

Marking lines by wording alone, rules "every line like this pays card X",
changing how the Cal or Discount libraries report rows.
