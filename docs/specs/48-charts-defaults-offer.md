# 48 Chart clicks, new default categories, rule offer counts (wave 22)

## Goal

The owner's feedback of 2026-12-05, before 0.1.0: `docs/FEATURES.md` F102,
F103 (Part A), F104, F105, F107 (Part B). Two Sonnet agents in parallel;
they own different files.

Read first: `AGENTS.md`, this spec, then only the files under your part's
Owns and what they import.

## Part A: one click rule for every Home chart (agent `wave22-charts`)

**Owns:** `src/renderer/src/components/home/*` (and their tests),
`src/renderer/src/pages/home-page.tsx`, `strings.ts` (only the Home chart
sections, mark additions `// spec 48 A`), the shortcut entries for Home
charts (`lib/shortcuts.ts`, `keyboard-help.tsx` only if needed).

1. **F102, the same rule in every Home chart that shows categories** (the
   donut "where the money went", money flow, month by month, category
   curves; leave the hero, left, budget and net cards alone):
   - Clicking a category that has children shows that chart for its
     children only, with a Back button (as money flow and month by month
     already do; reuse their way, do not invent a second one).
   - Clicking a category with no children goes back to all categories
     (the chart's default view).
   - A click never opens Transactions any more. Instead "Jump to
     transactions" is offered: as a small button inside the hover tooltip
     (the tooltip must stay open while the pointer moves into it), and in
     a right-click menu on the same mark. It opens Transactions filtered
     to that category and the chart's time window, as clicks do today.
   - Keyboard (spec 45 pattern, `lib/roving.ts`): Enter or Space does what
     a click does, Backspace goes back one level, `J` jumps to
     transactions. List `J` and Backspace under Home charts in `?`.
2. **F103.** "Spending by category through the month" (category curves)
   shows each day's spending, not a running total: a line per category
   through the days (or bars, if lines of single days read badly; say
   which in the report). Its sum line goes or becomes the day total. Move
   the card to the bottom of Home.
3. Tests: the pure parts (what a click does for a parent or a leaf, the
   per-day series). `npm run check` green. Screenshots, light, Demo: the
   donut inside a group with its tooltip showing "Jump to transactions",
   and the per-day curves card.

## Part B: default categories, the third kind, rule offer (agent `wave22-defaults`)

**Owns:** a new migration `src/core/db/migrations/0018_*.sql` and its test,
`src/core/demo/*`, `src/core/db/restore.test.ts` (only names that change),
`src/renderer/src/components/transactions/rule-offer.ts` (and a test),
`strings.ts` (only the `kinds` label, the rule offer strings, and new
strings marked `// spec 48 B`), the kind colors (find where income's green
is set; add yellow for `transfer` there).

1. **F104, new defaults.** Exactly this tree (names as written; pick an
   emoji and a soft color for each, in the style of the existing ones):

   ```
   expense
     Groceries       Supermarket, Local groceries, Specialty food
     Eating out      Restaurants & cafes, Delivery, Small treats
     Home            Rent, Bills & utilities, Arnona & building, Home & furniture
     Transportation  Public transport, Car, Taxis
     Shopping        Clothes & shoes, Online shopping, Other shopping
     Fun             Entertainment, Vacation, Sports & hobbies
     Personal        Personal care, Subscriptions, Education
     Health
     Family & gifts  Kids, Pets, Gifts & donations
     Fees & taxes
   income
     Salary, Side income, Refunds, Gifts received, Other income
   transfer
     Savings, Investments, Between my accounts, Cash withdrawals
   ```

   Migration 0018 replaces all categories with this tree **only on a
   profile just made**: no transactions (trashed count), no rules, no
   budget anywhere (`monthly_budget`, `budgetTotal`), and every category
   name still one the defaults after 0017 have. Any other profile keeps
   its categories untouched. Also clear `homeCurveCategories` when it
   replaces. Read 0017 for the guard's style. Tests: a fresh database has
   exactly the tree; a profile with one transaction, one rule, one budget,
   or one renamed category keeps its categories.
2. Update the Demo seed (`src/core/demo`) so every demo shop lands in a new
   category; the demo still shows spending in most groups. Fix tests whose
   category names changed (restore tests: names only).
3. **F105.** The `transfer` kind's label becomes "Transfers" (a
   placeholder: one string in `strings.ts`, the owner may rename it) and
   its color is a soft yellow wherever kinds have a color (income green,
   spending as today). Check both themes.
4. **F107.** Before the "Always put X in Y?" toast shows, call
   `rules:preview` with the rule the offer would make. When other rows
   would change, the toast's body says so in plain words, for example
   "Also sorts 12 other transactions, 8 of them uncategorized now." Count
   from the preview (`matches` minus the row just sorted; the
   uncategorized share from what the preview returns; if it only lists a
   sample, say "about"). No count line when nothing else changes. A failed
   preview shows the toast as today.
5. `npm run check` green. Screenshots, light, Demo: the Categories page
   (top and scrolled down), and the offer toast with a count
   (add a `?shot=` aid if there is none).

## All parts

- Own worktree, own branch. Do not merge, push or touch `dev`.
  Conventional commits. Keep it simple. No new dependencies.
- **Report** to `.claude/shots/REPORT.md`, at most 30 lines: what you did,
  test counts before and after, anything you could not do, any request for
  a file you do not own.
