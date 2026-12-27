# Spec 65: Shared expenses from Splitwise (F95)

Status: built 2026-12-26, merged into `dev` 2026-12-27; owner to test. Part C is not built.
An earlier version had a page where the user matched every expense by hand. It was
replaced the same day, since nearly every payment is on a tracked card and going over
them one by one was too much work. The git tag `splitwise-tab` keeps it. No migration was
added since, so both versions open the same files.

People who share bills see wrong numbers: the one who paid sees the whole
bill as spending, the others see nothing, and being paid back looks like
income. CoinLeak should count **my share**.

## Decided with the owner (2026-12-26)

1. Splitwise is an account whose rows are in Transactions with everything else. There
   is no page of its own and nothing has to be answered.
2. **An expense someone else paid** adds my share. **An expense I paid** takes off what
   the others owe me, because CoinLeak assumes the payment itself is already here and
   counts in full. When it is not, I switch that off on the row, and only my share counts.
3. A settle-up counts as neither spending nor income. Its bank line is found when that is
   clear, shown as such, and can be undone; otherwise I mark it.
4. Only expenses from the first day of the user's bank history count.
5. There is no "Shared expenses" category.
6. Foreign money is no big deal: one rate per currency and group, taken from my own purchases,
   and the user can type another. Nothing is looked up online.

## Three parts, in order

| Part | What | New risk |
|---|---|---|
| A | Drop a Splitwise export file on CoinLeak; my share counts | none: no network, no secret |
| B | What I paid, and settle-ups that are not income | none |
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
expense I am part of is one row in it.

| What happened | Bank or card row | Splitwise row | Counts as |
|---|---|---|---|
| I paid 600 for dinner, my share is 200 | -600 | **+400**, less spending | 200 |
| The same, with a card CoinLeak does not track | none | **-200** (switched off) | 200 |
| Someone else paid 200, my share is 100 | none | -100 | 100 |
| We settle up: I get 300 | +300, counts as nothing | hidden once linked | neither |

The bank row itself is never changed, so the balance check still works.

- What the others owe is flow `refund`, also with no category yet. It then needs review
  like any row without one (`flowOf`, `sharedExpense`).
- **Before the history**: what I paid before the first card transaction (the first bank
  one, with no card) counts as nothing, since its payment is in no total. It is gray under
  "not counted". When a later sync reaches further back, it counts (`historyStart`).
- With several payers the file does not say what I paid, but it does say what I am owed.
  Switched off, my share is not known, so it is ₪0 and says so. It stays in the list.
- Lines with no payment behind them, such as roommates who even out an unequal rent, need
  nothing: what I am owed comes off my rent.

`settleShared` (`ledger/shared-match.ts`) works all of this out again after every change to
the rows, and `refreshShared` once when a file opens.

A row gets its category from the user, else a saved rule, else the
one chosen for that Splitwise category at import, else none, like any bank row.

Names there are typed by hand, so a rule made from them starts as **contains** the main
word: "Gardener May + June" gives "Gardener" (`mainWord`). After sorting such a row by hand,
the offer opens the rule editor, which shows what the word catches before it is saved.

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

They need a rate: `shared_currencies.rate`, typed by the user, else
`auto_rate`, the shekels per unit over all my own purchases in that currency
from 14 days before the group's first expense in it to 14 days after the last.
It follows new syncs. With neither, those rows wait and count as nothing. Rates are whole
ten-thousandths and each row is rounded to the agora once.

### Importing

1. **Import CSV** in the Sync panel, where the last import's age shows too, or Finance
   accounts, **Splitwise**: drop the file or press Choose file.
   The window reads the text it was given and sends that to core; no path is
   used anywhere.
2. "Which one is you?" lists the person columns. "Which group is this?" picks
   a group already here or a new name (suggested from the file name).
3. The Splitwise categories found, each with a CoinLeak category to choose. A few obvious
   ones are filled in: the same name, Rent, the utilities, Dining out, Gas/fuel and Taxi (`USUAL`).
   Remembered; the next import asks only about new ones.
4. A preview in numbers: new, changed, removed, before the start date, not
   involving me, waiting for a shekel amount, before the history. It also shows both
   sides of the sum: my share of what others paid, and what comes off for what I paid,
   since a payment CoinLeak does not track would make that too much. When Splitwise's own balance is another number, it says
   that one too and why. The reasons are behind small info points (`InfoPoint`). Then **Import**.

Start date: the oldest bank or card row in the file. With none, ask for a day; the next
import starts from that day, and another one can be chosen.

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
- **Files overlap by design.** An export holds all of the group's past (one real file
  went back 28 months), so next month's has everything from this month's too. Same
  rows are recognised one by one and only the new ones are added.
- The group is known by its rows, not by the file's name: when at least half of a
  group's rows are in the file, its name and the user's column are filled in
  (`SharedFile.known`). Importing it under another name is refused, since every
  expense would count twice (`alreadyIn`). When the user's name is not in the file, they
  may have changed it on Splitwise, so each person's numbers are compared instead.
- A currency that left the group is owed nothing, and goes once no row needs its rate.
- A file made before the last one imported is refused (`older`,
  `shared_groups.exported_on`), since it would take newer expenses out.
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
- `shared_categories (name, category_id)`.
- `shared_expenses (transaction_id, kind, category, currency, cost, net, paid, matching)`.
- `shared_links (bank_id, shared_id, counted)`, each side at most once.

A row filled from `shared_categories` has a category and no `category_source`, so a
rule may still take it over (`ledger/shared-categories.ts`, called at the end
of every rules run). A waiting foreign row has amount 0 and its own currency
beside it, like a foreign card purchase before the bank knows the shekels.

**Other people's names** are kept with each expense (`shared_expenses.people`, migration
0024) and shown only on its own row, as who paid and for whom. They are in no log,
report or CSV export. A settle-up's own text is not stored.

Every place that reads `accounts.kind` or says `kind <> 'cash'` is checked:
the accounts list, balances, restore, CSV export, card bills, the sync panel,
the troubleshooting report. A `shared` account never shows a Sync button.

### In the window

- A card per group on Finance accounts: its name, "You are owed ₪300" or
  "You owe ₪120", when it was last imported, Import again, Remove.
- A row I paid says "Paid ₪600.00, share ₪200.00", with a switch, **Payment tracked by
  CoinLeak** ("Tracked" in a narrow window). Its hint explains it with a dinner. The row
  menu has the same, for a whole selection too. Undo puts back what was there.
- A row others paid says "Omer paid ₪200.00, your share ₪100.00". Pointing at that line, or
  pressing it, lists who paid and what part was for whom (`whoOf`). Where several people
  paid and shared it, the file does not say, and neither does the list.
- The group's line has Show transactions, and says what it adds to spending, what it takes
  off and the total, as the preview does.
- The exported CSV has "Counts as" when that is not the amount.
- A foreign row without a rate says "Needs an exchange rate"; the group's card
  says how many wait.
- Remove deletes the group's rows and links after a confirmation that says
  the totals go back to the bank's.

## Part B: settle-ups, and matches from before

- **Found by itself** (`linkSettleUps`): a bank, card or cash row with the same money the
  same way, within 7 days, that fits no other settle-up, and the settle-up fits no other
  row. Not a trashed, dropped, ignored, internal, installment or possible card-bill row.
  The bank row says **Splitwise payback** and counts as nothing. The import says how many
  it found.
- **By hand**: "This is a Splitwise payback" in the row menu of a bank line lists the
  settle-ups that went the same way, the same amount first (`paybacksFor`). The amounts
  may differ.
- **Not a Splitwise payback** undoes it, and that settle-up is not linked by itself again
  (`matching = 'ask'`), nor is that line to another one (`shared_freed`, migration 0027).
- **An edit can end a link**: when the money now goes the other way, or, for a link
  CoinLeak made (`shared_links.by_hand` 0), when the amounts no longer agree.
- One with no bank line is listed under "not counted".
- `import/shared-links.ts` holds these decisions; each returns the states before it, and
  `shared:restore` puts them back.

Expenses matched to their payment in the earlier version stay so: the payment counts as my
share (`shared_links.counted`, `countedOf`) and the expense is hidden. **Undo Splitwise
match** makes it a row like the others, with the same total. Its other answers stay too:
"less spending" (`own` with `money_back` 1) also from before the history, and "in cash"
(`own` with 0), which is the switch turned off. `back_rule` is not used any more.

## Tests

- The table above as a test: 300 spent, no income.
- The import: same file twice changes nothing; an edited, a removed and a
  duplicated expense; two payers; dollars; before the start date; a file with
  a broken row changes nothing.
- A settle-up is internal and stores no name; two currencies, each with a total.
- The chosen category after each thing that reruns rules, and none without a choice.
- What I paid: less spending with and without a category, the switch for one row and
  several, Undo, a later import, before the history, several payers, a foreign one.
- The preview's amount is what the import then takes off.
- Settle-ups: found, not guessed, picked by hand, taken apart, synced after the import.
- A file from the earlier version: matches and answers keep their totals.
- Removing a group puts every total back exactly.
- The others' names are in `shared_expenses` only, and never in the CSV export.
- Next month's overlapping file, the same group under another name, an older file.

## Finding an expense by its amount

A number in the search box finds rows by amount, not only by text: "1,250", "₪80" or
"12.5", with or without a sign. A whole number takes any agorot. A Splitwise expense is
found by the whole bill, by what it adds or takes off, and by my share. The Amount
column's filter looks at the whole bill too, when it is in shekels.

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
- What I paid is taken as tracked. When it was not, spending is too low until the switch is
  turned off. CoinLeak cannot know about a card that was never added.
- What comes off is on Splitwise's day, which can be another month than the payment's. The
  row's date can be changed (spec 66).
- One bank transfer that settles two groups can be linked to only one of them.
