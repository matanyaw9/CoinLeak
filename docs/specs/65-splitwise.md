# Spec 65: Shared expenses from Splitwise (F95)

Status: **draft, waiting for the owner's approval.** Nothing is built yet.

People who share bills see wrong numbers: the one who paid sees the whole
bill as spending, the others see nothing, and being paid back looks like
income. CoinLeak should count **my share**.

## Decided with the owner (2026-12-26)

1. Count my share, not what my bank paid.
2. An expense I paid links to the bank or card row by itself only when there
   is one clear match; otherwise CoinLeak asks. Every link shows and can be
   undone.
3. Only expenses from the first day of the user's bank history count.
4. A foreign expense waits, counting as nothing, until it has a shekel amount.
5. **Splitwise rows work like every other row**: a category, and money in with
   a spending category is less spending in it, not income. No special
   questions. Owing or being owed on Splitwise is fine: my share counts when
   the expense happened, not when it is settled.

## Three parts, in order

| Part | What | New risk |
|---|---|---|
| A | Drop a Splitwise export file on CoinLeak; my share counts | none: no network, no secret |
| B | Links to bank rows, and settle-ups that are not income | none |
| C | Get the data without exporting by hand | yes: decided after A and B work, see the end |

The import turns any source into one plain list, `SharedExpense[]`, and
everything after that list is the same. Part C only adds a second source.

```ts
interface SharedExpense {
  kind: "expense" | "payment";  // payment: a settle-up between people
  date: IsoDate;
  description: string;
  category: string;             // Splitwise's own name for it
  cost: Agorot;                 // the whole bill, in minor units of `currency`
  currency: string;
  net: Agorot;                  // what I paid minus my share
  paid: Agorot | null;          // what I paid; null when the source cannot say
}
```

## The money model

A Splitwise group is one account of a new kind, `shared`. It never syncs.
Each expense I am part of is one row in it, with **amount = `net`**.

| What happened | Bank row | Splitwise row | Counts as |
|---|---|---|---|
| I paid 600 for electricity, my share is 200 | -600 | +400 | Electricity 200 |
| Someone else paid 300 for water, my share is 100 | none | -100 | Water 100 |
| I am paid back 300 | +300 | -300 | neither: both internal |

Money in with a spending category is already a refund (`flowOf`), so no
total, chart or budget changes how it works. The bank row is never changed.

**Money in on a `shared` account is never income by default.** A row always
gets a category, in this order:

1. set by hand (never changed after),
2. the category of the bank row it is linked to (part B),
3. a saved rule,
4. the category the user chose for that Splitwise category at import,
5. "Shared expenses", a spending category made at the first import.

Steps 2, 4 and 5 run in one pass right after the rules, in the same
transaction, wherever the rules run. The rules engine clears what it did not
set, so the pass must always follow it. Test this order.

## Part A: import a file

### The file

Splitwise's website has "Export as spreadsheet" in a group's settings.
Checked against two real exports on 2026-12-26 (format only; nothing from it is
in this repo):

- UTF-8, no BOM, LF line ends, dates as `2026-03-05`, oldest first.
- `Date,Description,Category,Cost,Currency`, then one column per person: what
  they paid minus their share. Each expense row adds up to zero.
- Empty lines after the header and around the last row.
- The file ends with one `Total balance` row per currency, with a single space
  as category and cost; each person's column adds up to it exactly. Totals are
  known by their empty cost, not their words, which may be translated.
- Category names are Splitwise's own, in English ("TV/Phone/Internet").
- Two different expenses can share a date and a description.
- A settle-up made with the Settle up button has the category `Payment` and
  the text "<name> paid <name>".
- One file can mix currencies, row by row.

The sample for tests is `src/core/testing/splitwise.ts`: made up, same layout.
It is text in a `.ts` file because the repo ignores every `.csv`, on purpose.

### Reading it

- `src/core/import/csv.ts`: a small CSV reader (quotes, commas and line breaks
  in quotes, BOM, CRLF). No dependency. Nothing about Splitwise in it, so a
  bank file can use it later.
- `src/core/import/splitwise.ts`: rows to `SharedExpense[]`. Amounts are read
  from the text into integers, never through a float.
- `paid`: when I am the only one with a positive number, I paid the whole
  cost. Otherwise null.
- A file that is not a Splitwise export, or has one bad row, is refused whole
  (`FILE_NOT_SPLITWISE`) and changes nothing. Limit: 5 MB.
- Each person's column must add up to the last row's total for it, and each
  expense row must add up to zero to within one agora. If not, refuse.

### Settle-ups and paybacks

- **A `Payment` row is internal**, always: it moves a debt, it is no spending.
  Its text names people, so it is stored as "Settle-up".
- **A payback written as a normal expense** cannot be told from a purchase one
  person made for another. It is an ordinary row with a category. If both it
  and the bank's money in have the same category, they cancel out.
- The bank side of a settle-up (a Bit transfer, say) still looks like income
  until part B links it. Giving it a spending category would count the refund
  twice, because the group's rows already took the others' share off. Until
  part B the user ignores that bank row; the import's last step says so.

### Foreign expenses

A trip can be all foreign, so typing every amount is too much work. Proposed,
**not decided**: one rate per currency and group ("1 CHF = 4.20 shekels"),
typed by the user at import and changeable later, and any single row can get
its own shekel amount. Without a rate its rows wait and count as nothing.
CoinLeak never looks up a rate. The rate is kept as a whole number of
ten-thousandths, and a row's shekels are rounded to the agora once.

### Importing

1. Finance accounts: **Add shared expenses**: drop the file or press a button
   that opens the file dialog. Main reads the file; the window never gets its
   path.
2. "Which one is you?" lists the person columns. "Which group is this?" picks
   a group already here or a new name (suggested from the file name).
3. The Splitwise categories found, each with a CoinLeak category to choose.
   Remembered; the next import asks only about new ones.
4. A preview in numbers: new, changed, removed, before the start date, not
   involving me, waiting for a shekel amount. Then **Import**.

Start date: the oldest bank or card row in the file. With none, ask for a day.

### Importing again

An export is always the whole group, so it is compared with what is here:

- The same row (date, description, cost, currency, net, and a counter for
  identical ones): nothing changes.
- Exactly one left over here and one in the file with the same date and
  description: the same expense, edited. With more than one of either, they
  count as removed and new, never guessed. An edited row changes its amount in
  place; its note, hand-set category, shekel amount and link stay.
- Here but not in the file: gone (`gone_at`), in Needs review, as for a
  dropped card charge. Never deleted silently.
- A row the user emptied from Trash does not come back.

### Data

Next free migration number (spec 62 also adds one):

- `accounts.kind` gains `'shared'` (rebuild the table as 0010 did).
  `provider = 'splitwise'`, `account_number` = the group's name,
  `sync_enabled = 0`, `balance` = my total from the file's last row.
- `shared_groups (account_id, me, start_date)`: `me` is my column's name.
- `shared_categories (name, category_id)`.
- `shared_amounts (transaction_id, amount)`: shekels typed for a foreign row,
  and `shared_rates (account_id, currency, rate)`, if the proposal is taken.
- `shared_links`, for part B.

**Other people's names are not stored**: not the columns, not a settle-up's
text. An expense's own description is kept as written. Logs get counts only.

Every place that reads `accounts.kind` or says `kind <> 'cash'` is checked:
the accounts list, balances, restore, CSV export, card bills, the sync panel,
the troubleshooting report. A `shared` account never shows a Sync button.

### In the window

- A card per group on Finance accounts: its name, "Friends owe you ₪300" or
  "You owe ₪120", when it was last imported, Import again, Remove.
- Rows in Transactions carry a Splitwise mark and the whole cost: "your part
  of ₪600". For an expense I paid: "₪400 of ₪600 was for others".
- A foreign row says "Type the shekel amount" and is in Needs review.
- Remove deletes the group's rows and links after a confirmation that says
  the totals go back to the bank's.

## Part B: links and settle-ups

`shared_links (shared_id, bank_id, state, by_user)`, `state` is `linked` or
`rejected`. A pair the user undid is `rejected` and is never linked again by
itself. One bank row links to one Splitwise row at most.

**An expense I paid** looks for a row of money out on a bank, card or cash
account that equals `paid`, from 14 days before the expense's date to 3 days
after (people write expenses down late). Not trashed, gone, internal, ignored
or already linked.

**A settle-up** looks
the same way for a row that equals it in the right direction, from 7 days before to 7 days after. When linked, the bank row is
internal too, with the words "Splitwise settle-up".

- Exactly one candidate, and that row is a candidate for nothing else: link.
- Several, or none for a settle-up: Needs review asks "Which payment was
  this?" with the candidates, "Another one..." and "It is not in CoinLeak"
  (paid in cash, say). Until answered, nothing is internal on the bank side.
- An expense with no candidate is not a question: its numbers are right
  without a link.
- A foreign expense I paid, once linked, gets its shekels from the bank row
  itself: the bank's amount times `net / paid`. A foreign settle-up is linked by
  hand, since the shekels sent never equal the francs.
- By hand from either row's menu: Link to..., Undo link. All by keyboard.

Two things already here must agree:

- **Card bills** (`card-bills.ts`) rewrites `internal` on bank rows. A row
  linked to a settle-up counts as decided there, and undoing the link hands
  it back.
- **Paid back** (spec 33) on a settle-up would count the refund twice: refuse
  it and say why.

## Tests

- The table above as a test: Electricity 200, Water 100, no income, balance 0.
- The import: same file twice changes nothing; an edited, a removed and a
  duplicated expense; two payers; dollars; before the start date; a file with
  a broken row changes nothing.
- A settle-up is internal and stores no name; two currencies, each with a total.
- The category order, after each thing that reruns rules.
- Links: one match, two matches, two expenses competing for one row, undo
  then import again, a settle-up and a card bill of the same amount.
- Removing a group puts every total back exactly.
- No person's column name or settle-up text in the database or the log.

## Not here

Writing to Splitwise, splitting a row inside CoinLeak, showing who owes what
per person, exchange rates, and importing a bank's or card's own file (its
own spec: the same purchase from a file and from a sync must not count twice).

## Part C: without exporting by hand (not decided)

| Way | Good | Bad |
|---|---|---|
| **1. Official API with a personal key** | One click after setup. Exact: ids, who paid what, edits | A stored secret. The documented key also works on calls that change or delete things, and no read-only key is documented. Splitwise may ask for a Pro plan, and its terms ask the app for a privacy policy |
| **2. A login window, like a bank** | No stored secret, the same safety as a sync. The user logs in and CoinLeak takes the same export file as part A | Not tested. Signing in with Google needs Google's pages allowed |
| **3. Reading the pages (scraping)** | No export needed | Breaks when the site changes. No permission found for it in the terms |

Way 1 was chosen on 2026-12-12. Way 2 is worth a one-hour test first: it reuses
part A whole and needs no new kind of trust.

Whichever it is, before any code: a decision in `REQUIREMENTS.md`, off by
default, its own network session that reaches Splitwise only. For way 1 also:
only the two calls that read (`get_current_user`, `get_expenses`), the key
encrypted by the system's key store and refused when there is none, kept on
this computer and never in the `.coinleak` file, and a Forget key button.

## Changes to REQUIREMENTS.md when approved

- "Not in v1": remove "splits".
- Glossary: Shared account, Shared expense, Settle-up.
- Money model: internal also covers a settle-up.
- A milestone row for part A, then one for part B.
