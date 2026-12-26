# Spec 65: Shared expenses from Splitwise (F95)

Status: parts A and B built 2026-12-26 on `spec/splitwise`. Part B was rebuilt the
same day around the Match Splitwise screen; owner to test. Part C is not built.

People who share bills see wrong numbers: the one who paid sees the whole
bill as spending, the others see nothing, and being paid back looks like
income. CoinLeak should count **my share**.

## Decided with the owner (2026-12-26)

1. **An expense I paid is matched to the transaction it already is** (bank,
   card or cash). **An expense someone else paid is added** as a new
   transaction, with my share. That is the whole feature.
2. A matched transaction counts as **my share**, not its full amount. So a
   settle-up counts as neither spending nor income, whichever way it goes.
3. The user makes every match, on a screen of its own. CoinLeak only suggests the
   clear ones, and nothing counts differently until the user accepts them.
   (Matching by itself was built first and dropped: it hid which payment went
   where.) Every match shows and can be undone.
4. Only expenses from the first day of the user's bank history count.
5. Splitwise is a finance account like the others, with its groups inside. There
   is no "Shared expenses" category.
6. Foreign money is no big deal: what I paid already has shekels from my card.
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
| I paid 600 for dinner, my share is 200 | -600, counts as -200 once matched | hidden: it is the same purchase | 200 |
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

**An expense I paid, or a settle-up, is never a transaction of its own.** Until it is
matched its payment counts in full, as any bank row does, and the expense waits
on the Match Splitwise screen. The exception is one the user marks **Not in
CoinLeak** (`matching = 'own'`): it becomes a transaction with my share. The other
is one whose payment is here but not picked: it becomes money back, see below. A
settle-up, or an expense with an unknown share, then counts as nothing.
`HIDDEN_SHARED_SQL` is that rule.

A row others paid gets its category from the user, else a saved rule, else the
one chosen for that Splitwise category at import, else none, like any bank row.
A matched row keeps the category of the bank row.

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

1. The Splitwise page, or Finance accounts, **Splitwise**: drop the file or press Choose file.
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
- **Files overlap by design.** An export holds all of the group's past (one real file
  went back 28 months), so next month's has everything from this month's too. Same
  rows are recognised one by one and only the new ones are added.
- The group is known by its rows, not by the file's name: when at least half of a
  group's rows are in the file, its name and the user's column are filled in
  (`SharedFile.known`). Importing it under another name is refused, since every
  expense would count twice (`alreadyIn`).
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
0024), because without them the user cannot tell what an expense was. Only the
Splitwise page shows them. They are in no log, report or CSV export; those get counts
only. A settle-up's own text is still not stored.

Every place that reads `accounts.kind` or says `kind <> 'cash'` is checked:
the accounts list, balances, restore, CSV export, card bills, the sync panel,
the troubleshooting report. A `shared` account never shows a Sync button.

### In the window

- A card per group on Finance accounts: its name, "You are owed ₪300" or
  "You owe ₪120", when it was last imported, Import again, Remove.
- A matched row shows my share, "your share of ₪600.00" under it, and the
  expense's name on Splitwise. A row others paid says "Your share: ₪100 of ₪200".
- The group's line has a **Answer 35** button (or "12 matched") that opens the screen
  for that group, and Show transactions, which lists what others paid and the
  payments matched to the group.
- Transactions has one line, "35 Splitwise expenses to answer", that opens it too.
- The exported CSV has "Counts as" when that is not the amount.
- A foreign row without a rate says "Needs an exchange rate"; the group's card
  says how many wait.
- Remove deletes the group's rows and links after a confirmation that says
  the totals go back to the bank's.

## Part B: matching

### One question (`answer-panel.tsx`)

For the total it does not matter which purchase it was, only whether the payment is
already counted in CoinLeak. So the right side asks **How did you pay for this?**

| Answer | What is added | 300 paid, 100 mine |
|---|---|---|
| **With a card or account in CoinLeak**, also when it was several purchases | What the others owe me comes off, in the expense's category (`setSharedBack`) | 300 - 200 |
| **In cash, or with something not in CoinLeak** | My share only, in the expense's category (`setSharedOwn`) | 100 |

- **The category** is on the expense's card, on the left, and both answers use it. It
  starts as the one chosen for Splitwise's own category (`shared_categories`), and the
  answer keeps what the card shows (`category_source = 'user'`). With none, both answers
  wait until one is chosen, unless there is nothing to count. A pick that is not the one
  for its Splitwise category offers it for all of them, "Put everything Splitwise calls
  "Dining out" in Restaurants?" (`setSharedCategoryFor`), later imports too; rows a
  person or a rule sorted stay. A matched expense has its payment's category, and a
  settle-up has none.
- **Why does it matter?** explains it with that example, on hover or keyboard focus.
- A payment CoinLeak found is not offered here, since it broke the flow (a user report).
  It is in **Look at all** above the lists, and ticked in Find the payment.
- **Find the payment** opens the list below, for who wants to be exact. A match also
  puts the reduction in the category and month of the purchase itself.
- A settle-up goes straight to the list. Which payment it was does matter there: it
  would count as income otherwise. **It was in cash** counts nothing.
- **Before the history**: an expense older than the first card transaction (the first
  bank one, with no card) is gray, waits for nothing and is not counted as waiting,
  unless its payment was found (`historyFrom`). It can still be answered. When a later
  sync reaches further back, it waits like the others.
- Without a match lists what was answered without picking a payment. **Change this
  answer** asks again.

### The lists (`/splitwise`)

In the sidebar as **Splitwise**, under Transactions, with the number that wait (key
`W`). It opens on To answer. **Add spreadsheet**, or dropping the file anywhere on the
page, imports a group; with none yet, the page says how to get the file.

Left: what I paid on Splitwise and the settle-ups, filtered by To answer (the default),
Matched, Without a match or All. Each line says for whom it was, who else paid, the
category and the group; the chosen one lists every amount. Right: the payments it can
be, within 45 days, or any date with a search by name or amount.

- The sides are titled **Splitwise transactions** and **Existing transactions** ("Possible
  matches for ..."). Both have a search and a sort. The right also shows
  each payment's category and filters by it (a category means everything under it, on
  any date), and
  can sort by the closest date. A category can be set right there, with the same
  "Always put X in Y?" offer as on Transactions, and **Show in Transactions** opens
  that page on the payment. Splitwise reopens on the same line. By default the left is newest
  first and the right best match first: the same amount, then the nearest in amount
  and days together (`scoreOf`).
- The user can stop at any point: each answer is saved at once, a line says how many
  are done, and the page opens again on the line they were on (`match-place.ts`).
- Settle-ups I received are here too, though I paid nothing: without a match the
  money coming in would count as income.
- Payments matched to another expense are hidden, with a line saying how many and
  whether one has this same amount. **Show** lists them, "Matched to ...", and **Move the
  match here** takes one. The other expense waits again.
- "Same amount" and "₪4.87 apart" say how close each is. The suggestion, or a
  free payment of the same amount, is chosen to start with.
- Each answer and **Undo match** go on to the next expense. Its toast names the answer,
  the amount and the expense, with the icon of the button it came from. **Undo**, or
  Ctrl+Z (one answer back each time, this visit's), takes it back and returns to that
  line. Toasts are at the top on this page, so none covers a button.
- **Look at all 12** opens the clear suggestions side by side, each Splitwise line and
  the payment beside it, all ticked. The user clears the wrong ones and presses
  Match. Nothing can be accepted unseen.
- The chosen Splitwise line is shown large on top of its list, with who paid and for
  whom. An arrow between the panes says which way it goes: new from Splitwise, into
  what is already in CoinLeak.
- After an import with something to match, the screen opens by itself.
- Keys, so nothing needs the mouse: arrow keys choose an expense. **Enter** answers
  with the card; **Shift+Enter** answers with cash (not
  Backspace: a slip while fixing the search would add cash). They press the buttons on
  the right, and only once there is a category. Without one, the category search opens
  by itself after an answer or a click, when Tab reaches it, and on Enter when the
  arrows got there. It opens over the answers, so the list stays in sight. Right
  goes to the answers and Left goes back. In the payments list Enter matches.

### Less spending

Some lines have no payment behind them: roommates who do not pay the same rent write
"Rent balance, 200" each month, paid by the two with small rooms, owed in full by the
third. Nobody pays anything; the debt is a discount on their rent.

- This is the first answer too: "none of this was for you". The Splitwise row becomes
  money back in the category: plus what I am owed, flow `refund`.
- For these, and when more of the same name wait, a dialog then asks whether every line of that name is like this: **Only this one**,
  or all of them and new ones. Only the second makes a rule (`back_rule`, migration
  0025) that later imports follow (`copyMoneyBack`). **Ask me again for new ones** ends
  it, and Undo takes it back too.
- The later settle-up of that debt counts as neither, as always, so it is not
  counted twice.
- Stored as `matching = 'own'` with `money_back = 1` (migration 0023). Listed under
  Without a match, where each can be put back.

Example: 6,000 rent paid every three months, and 100 owed each month: 1,900 a month.

### Suggestions (`suggestedMatches`, never stored)

A row of money the right way on a bank, card or cash account, not trashed,
dropped, ignored, internal, a possible card bill, an installment or matched
already:

- **An expense I paid**: the same amount, from 14 days before its date to 3
  days after (people write expenses down late).
- **A settle-up**: the same amount, from 7 days before to 7 days after.
- Foreign: the same amount in the same currency (`original_amount`).
- Only when the expense fits one row and that row fits no other expense.

An undone match is not suggested again (`matching = 'ask'`).

`import/shared-links.ts` holds the screen's data and the user's decisions; each
returns the states before it, and `shared:restore` puts them back.
`ledger/shared-match.ts` runs after every change to the rows and works out what
each match counts as.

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
- The chosen category after each thing that reruns rules, and none without a choice.
- Less spending: the rent example, a later import, Undo.
- Matching: nothing counts before Match, one match, two matches, two expenses
  competing for one row, moving a payment and its Undo, all or none, undo
  then import again, a settle-up and a card bill of the same amount.
- Removing a group puts every total back exactly.
- The others' names are in `shared_expenses` only, and never in the CSV export.
- Next month's overlapping file, the same group under another name, an older file.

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
- A purchase paid in installments or in several parts is several bank rows; only one can
  be matched. The first answer needs no match and is right for it.
- That answer is wrong when the payment is not in CoinLeak: spending is then too low.
  CoinLeak cannot know about a card that was never added.
- One bank transfer that settles two groups can be matched to only one of them.
