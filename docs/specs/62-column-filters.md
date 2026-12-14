# Spec 62: Filters on the column headers, and an amount range

Owner, 2026-12-15: "every filter option will be above its column, instead
of one big filter dropdown. As I scroll down I should still see the header
line with the filters on top. Should also be able to filter from and to an
amount of money."

Read first: `AGENTS.md`, `docs/specs/17-*.md` (sort and filter),
`docs/specs/31-*.md` (column headers, keyboard), `docs/specs/55-*.md`
(paid with), `src/renderer/src/pages/transactions-page.tsx`,
`components/transactions/list-header.tsx`, `list-tools.tsx`,
`list-view.ts` and its test, `transaction-row.tsx` (column widths),
`lib/roving.ts`, `src/core/ledger/queries.ts` (`TransactionFilter`).

## Owns

- `src/renderer/src/components/transactions/list-header.tsx`,
  `list-tools.tsx`, `list-view.ts` and their tests; new small files in
  that folder if a column's popover reads better on its own
- `src/renderer/src/pages/transactions-page.tsx`
- `src/renderer/src/strings.ts` (the `listHeader` and `txTools` blocks)
- `src/renderer/src/lib/shortcuts.ts` (or wherever the Keyboard shortcuts
  list lives) only to update a filter entry
- `src/core/ledger/queries.ts` and its test, `src/shared/types.ts`:
  additive only (the amount range)

No IPC channel changes beyond the new optional filter fields. No window
security file.

## Build

### 1. One filter per column

Remove the big **Filter** button. Each column header keeps its sort button
and gets a small filter button next to it (a funnel icon, filled or with a
dot when that column has an active filter). It opens a popover under that
column with the same choices the big menu had, split by column:

| Column | Filter |
|---|---|
| Date | Days from and to, inside the chosen month or period (two date fields; empty means no limit). |
| Description | The search text (move the search box here as the filter; keep `/` or the existing shortcut focusing it), plus **Pending** and **Needs review**. |
| Category | Categories, as today (tree, Uncategorized). |
| Account (the chip column, today an unlabeled spacer, now labeled "Account") | Money accounts and Cash, and **Paid with**. Shown from the `lg` width like the column; below `lg` these choices move into the Description popover so nothing is lost. |
| Amount | **Kind** (spending, income, ignored, card bills: today's flow choices) and **From / To amount** in shekels. |

The Needs review tab, Show card bills toggle and filter chips row stay as
they are. Chips keep their remove buttons, and a chip for the amount range
reads like "₪50 to ₪200", "From ₪50", "Up to ₪200".

### 2. Amount range

- `TransactionFilter` gets `amountMin?: Agorot` and `amountMax?: Agorot`,
  compared with the row's **size** (`ABS(amount)`), so "₪50 to ₪200"
  finds both spending and refunds of that size. Kind narrows direction.
  Both ends are inclusive. Core validates them (non-negative integers,
  min not above max, else `BAD_REQUEST`).
- In the popover: two number fields with a ₪ sign, decimals allowed,
  converted to agorot with `toAgorot` (or the renderer's existing helper).
  An empty field is no limit. Typing min above max shows a short inline
  note and does not apply. Enter applies, Esc closes.
- Day totals and the summary bar follow the filter as every other filter
  does today.

### 3. The header stays in view

- The column header row (with its filters) stays at the top while the list
  scrolls, as the sort header does today, under the select-all row.
- It also stays when a filter leaves **no rows**, so the user can change or
  clear it (today the header hides on an empty list). The empty state
  "Nothing matches" shows below it.
- Popovers open below the header and are not cut off by the scroll area.

### 4. Keyboard

The header row is one Tab stop (`lib/roving.ts`): arrow keys move between
the sort and filter buttons, Enter or Space opens a filter, Esc closes it
and returns focus to its button. Inside a popover, Tab moves through the
fields and lists as usual. Update the Keyboard shortcuts list if a filter
shortcut existed for the big menu.

## Tests

- Core: amount range on spending and on refunds, inclusive ends, only min,
  only max, together with a Kind filter, rejected bad values.
- `list-view.ts`: the view to filter mapping for the date range and amount
  range, and the chip texts.
- Renderer: each column's popover holds its choices; the header stays when
  the list is empty; keyboard path (arrows, Enter, Esc).
- Screenshots, light and dark: the header with an active filter on two
  columns, the Amount popover open, and the list scrolled down with the
  header still on top. Also one at a narrow width (below `lg`).

## Out of scope

Saving filters between sessions, filters on Home or Categories.
