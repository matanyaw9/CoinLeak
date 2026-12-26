# Spec 65: Shared expenses from Splitwise (F95)

Status: parts A and B built 2026-12-26 on `spec/splitwise`, owner to test. Part C
is not built.

People who share bills see wrong numbers: the one who paid sees the whole
bill as spending, the others see nothing, and being paid back looks like
income. CoinLeak should count **my share**.

## Decided with the owner (2026-12-26)

1. **An expense I paid is matched to the transaction it already is** (bank,
   card or cash). **An expense someone else paid is added** as a new
   transaction, with my share. That is the whole feature.
2. A matched transaction counts as **my share**, not its full amount. So a
   settle-up counts as neither spending nor income, whichever way it goes.
3. CoinLeak matches by itself only when there is one clear match; otherwise it
   asks. Every match shows and can be undone.
4. Only expenses from the first day of the user's bank history count.
5. Foreign money is no big deal: what I paid already has shekels from my card.
   For the rest, one rate per currency and group, taken from my own purchases,
   and the user can type another. Nothing is looked up online.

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

A Splitwise group is one account of a new kind, `shared`. It never syncs. Each
expense I am part of is one row in it, and its amount is minus my share.

| What happened | Bank, card or cash row | Splitwise row | Counts as |
|---|---|---|---|
| I paid 600 for dinner, my share is 200 | -600, counts as -200 | hidden: it is the same purchase | 200 |
| Someone else paid 200, my share is 100 | none | -100 | 100 |
| We settle up: I get 300 | +300, counts as nothing | hidden | neither |

`shared_links.counted` is what a matched row counts as. `LEDGER_SQL` gives every
row `counted` (its amount when there is no match), and every sum adds that up. The
bank row itself is never changed, so the balance check still works.

Counting the full 600 until friends pay back was considered and dropped: friends
send the difference after netting what I owe them, so the total ends up too high.

**What a match counts as** (`countedOf`): the row's own shekels times my share
of what I paid. So a tip on top is split the same way, and so is a card's
own price for francs.

**An expense I paid with no match yet** counts as nothing and asks, in Needs
review, "Which payment was this?": Choose payment, or Not in CoinLeak, which
counts my share on the Splitwise row. Its payment, if it is here, still counts
in full, so no spending is hidden.

A shared row always gets a category, in this order: set by hand, a saved rule,
the one chosen for that Splitwise category at import, "Shared expenses". The last
two run right after the rules, in the same transaction. A matched row keeps the
category of the bank row.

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
  expense row must add up to zero, give or take one agora per person. If not,
  refuse.

### Settle-ups and paybacks

- **A `Payment` row is internal**, always: it moves a debt, it is no spending.
  Its text names people, so it is stored as "Settle-up".
- **A payback written as a normal expense** cannot be told from a purchase one
  person made for another, so it is treated as one.

### Foreign expenses

What I paid abroad takes its shekels from the matched card row. What others
paid there needs a rate: `shared_currencies.rate`, typed by the user, else
`auto_rate`, the shekels per unit over all my own purchases in that currency
from 14 days before the group's first expense in it to 14 days after the last.
It follows new syncs. With neither, those rows wait and count as nothing. Rates are whole
ten-thousandths and each row is rounded to the agora once.

### Importing

1. Finance accounts, **Shared expenses**: drop the file or press Choose file.
   The window reads the text it was given and sends that to core; no path is
   used anywhere.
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
  place; its note, hand-set category and match stay.
- Here but not in the file: gone (`gone_at`), in Needs review, as for a
  dropped card charge. Never deleted silently.
- A row the user emptied from Trash does not come back.

### Data

Migration `0022_shared_expenses.sql` (spec 62-debts, not built, takes the next
free number):

- `accounts.kind` gains `'shared'` (rebuilt as 0010 did). `provider` is
  `splitwise`, `account_number` and `name` are the group's name, and it can
  never sync.
- `shared_groups (account_id, me, start_date, imported_at)`: `me` is the name
  of my own column.
- `shared_currencies (account_id, currency, balance, rate, auto_rate)`.
- `shared_categories (name, category_id)`; the name `''` is "Shared expenses".
- `shared_expenses (transaction_id, kind, category, currency, cost, net, paid, matching)`.
- `shared_links (bank_id, shared_id, counted)`, each side at most once.

A row filled by the last two steps has a category and no `category_source`, so a
rule may still take it over (`ledger/shared-categories.ts`, called at the end
of every rules run). A waiting foreign row has amount 0 and its own currency
beside it, like a foreign card purchase before the bank knows the shekels.

**Other people's names are not stored**: not the columns, not a settle-up's
text. An expense's own description is kept as written. Logs get counts only.

Every place that reads `accounts.kind` or says `kind <> 'cash'` is checked:
the accounts list, balances, restore, CSV export, card bills, the sync panel,
the troubleshooting report. A `shared` account never shows a Sync button.

### In the window

- A card per group on Finance accounts: its name, "You are owed ₪300" or
  "You owe ₪120", when it was last imported, Import again, Remove.
- A matched row shows my share, "your share of ₪600.00" under it, and the
  expense's name on Splitwise. A row others paid says "Your share: ₪100 of ₪200".
- The group's card says how many of my payments are matched and how many ask.
- The exported CSV has "Counts as" when that is not the amount.
- A foreign row without a rate says "Needs an exchange rate"; the group's card
  says how many wait.
- Remove deletes the group's rows and links after a confirmation that says
  the totals go back to the bank's.

## Part B: matching

`ledger/shared-match.ts` runs after every change to the rows (at the end of the
card bill pass). `import/shared-links.ts` holds what the user decides.

By itself it matches a row of money the right way on a bank, card or cash
account, not trashed, dropped, ignored, internal, a possible card bill, an installment
or matched already:

- **An expense I paid**: the same amount, from 14 days before its date to 3
  days after (people write expenses down late).
- **A settle-up**: the same amount, from 7 days before to 7 days after.
- Foreign: the same amount in the same currency (`original_amount`).
- Only when the expense fits one row and that row fits no other expense.

By hand, from the strip or the row's menu: a list of free rows within 45 days, the
nearest amount first. Undo Splitwise match is in the menu of the matched row; that
pair, and that expense, is never matched by itself again (`matching = 'ask'`).

- A settle-up with no match is not a question (it may be cash): it shows as not
  counted, and its menu can choose the payment.
- With several payers the file does not say what I paid. The payment does, so
  such an expense only counts once matched by hand.
- An expense that leaves the group gives its payment back in full. A dropped
  payment frees its expense. A trashed payment keeps its match, so neither counts.
- A matched settle-up is internal by its match, so card bills never decide it.

## Tests

- The table above as a test: 300 spent, no income.
- The import: same file twice changes nothing; an edited, a removed and a
  duplicated expense; two payers; dollars; before the start date; a file with
  a broken row changes nothing.
- A settle-up is internal and stores no name; two currencies, each with a total.
- A category after each thing that reruns rules.
- Links: one match, two matches, two expenses competing for one row, undo
  then import again, a settle-up and a card bill of the same amount.
- Removing a group puts every total back exactly.
- No person's column name or settle-up text in the database or the log.

## Not here

Writing to Splitwise, splitting a row inside CoinLeak, showing who owes what
per person, looking up exchange rates, and importing a bank's or card's own file (its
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

## Known limits

- An expense where I paid exactly my own share looks like one I am not in, and
  is left out. Its payment counts in full, which is my share.
- A purchase paid in installments is several bank rows; only one can be matched.
- One bank transfer that settles two groups can be matched to only one of them.
