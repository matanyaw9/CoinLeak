# 54 Clear dates, "+" on each day, colored kinds (F111, F112, F113)

## Goal

Owner, 2026-12-06:
- "dates must be clear. dd-mm-yyyy" (F111)
- "A small + button should be in transactions near every day offering the
  user to add a cash transaction on that day." (F112)
- "When selecting between income and spending, there should also be a
  neither option, and they should have a color because they are easy to
  miss." (F113)

One Sonnet agent. Read first: `AGENTS.md`, this spec,
`src/renderer/src/lib/format.ts`, every `type="date"` input
(`manual-dialog.tsx`, `month-picker.tsx`, `sync-range-section.tsx`),
`manual-form.ts`, `day-header.tsx`, `transactions-page.tsx` (how Add cash
opens), `components/common/segmented.tsx`, the `Choices` control in
`components/categories/category-editor.tsx`, `category-quick-add.tsx`,
`lib/roving.ts`, `lib/shortcuts.ts`.

**Owns:** `lib/format.ts` and its test, a new
`components/common/date-field.tsx` (and a test for its pure parts), the
three files with date inputs, `manual-dialog.tsx`, `manual-form.ts` and
its test, `day-header.tsx`, `transactions-page.tsx` (wiring only),
`segmented.tsx`, `category-editor.tsx` (the `Choices` look only),
`category-quick-add.tsx`, `strings.ts`, the shortcut list, the CSS tokens
in `globals.css` if a tint is needed. Nothing in main, core or shared.

## 1. Dates as dd-mm-yyyy (F111)

- **Every date the app writes in numbers** is `dd-mm-yyyy`, for example
  `05-12-2026`. One helper in `format.ts` (`formatDateNumeric`), used
  everywhere a numeric date shows. Dates written in words ("Saturday,
  5 December") stay as they are.
- **Every date the user types** uses a new `DateField` instead of
  `<input type="date">` (whose format follows the computer's language,
  so it shows `12/05/2026` on an American Windows):
  - a text box showing and accepting `dd-mm-yyyy` (also accept `/` and `.`
    as separators and one-digit day or month, and show it back as
    `dd-mm-yyyy` when the box is left);
  - ↑ and ↓ move the date by a day while the box has focus;
  - a small calendar button that opens the system date picker (a hidden
    `type="date"` input and its `showPicker()`); picking a day fills the box;
  - a date that does not exist (31-02-2026) shows a short message under
    the box and the form does not submit;
  - the value given to and taken from the form stays `yyyy-mm-dd`
    (`IsoDate`), so nothing outside the field changes.

## 2. "+" on every day (F112)

- Each day header in Transactions (the "SATURDAY, 5 DECEMBER" line) gets a
  small `+` button next to the day's total, muted until the pointer is on
  the header (then clear), with the hint "Add cash on 5 December".
- It opens the existing Add cash dialog with that day as the date.
- Keyboard: these buttons are not Tab stops (the list stays one Tab stop,
  F83). Instead, the existing Add cash key, pressed while a row is
  focused, starts the dialog on that row's day. Say so in the shortcut
  list text.

## 3. Neither, and colors (F113)

- **The cash dialog's choice** becomes three options: **Spending**,
  **Income**, **Neither** (hint: "Money moved between your own pockets,
  for example cash put into savings: not spending, not income").
  - Spending and Income work as today.
  - Neither: the amount leaves the cash wallet (stored negative, like
    Spending), and the category picker shows the "Between my pockets"
    categories first. The row only counts as neither when it has such a
    category, so with Neither chosen the category is required and must be
    a "Between my pockets" one. Say so under the picker and do not submit
    without it.
  - Editing an existing cash row whose category is a "Between my pockets"
    one opens on Neither.
- **Colors, so the choice cannot be missed.** The selected option is
  tinted with its kind's color, and every option carries a small dot of
  its color, selected or not:
  - Spending: the app's warm red (`status-over`),
  - Income: green (`status-on-track`),
  - Neither / Between my pockets: yellow (`kind-transfer`).
  Apply the same to the kind choice in the quick new-category form and in
  the category editor (Spending, Income, Between my pockets). Light and
  dark themes both readable.

## Tests (vitest)

- `format.ts`: `formatDateNumeric` gives `05-12-2026`.
- `DateField` pure parts: parsing (`5-12-2026`, `05/12/2026`, `5.12.2026`
  all give `2026-12-05`; `31-02-2026` and `abc` are refused), formatting
  back, ↑ and ↓ across a month end.
- `manual-form.ts`: Neither stores a negative amount; Neither without a
  "Between my pockets" category is refused; an edited row with such a
  category opens on Neither.

## Acceptance

`npm run check` green. Screenshots (light and dark): the Add cash dialog
on Neither with the colored choice and a date in `dd-mm-yyyy`, a day
header with its `+` (use or add a `?shot=` scene that hovers or shows it),
and the quick new-category form's colored kinds. Report to
`.claude/shots/REPORT.md`.

## 4. Jump to the cash you just added (F114, added 2026-12-06)

Owner: "The popup of a cash transaction added should be clickable and make
me jump to that specific transaction (making the dates change to that
specific month)."

- The "Cash added" (and "Cash updated") message gets a **Show it** action
  (sonner's `action`), and clicking anywhere on the message does the same.
- Show it: Transactions switches to the row's month (`usePeriod().showMonth`),
  clears any search or filter that would hide the row, scrolls the row
  into view, focuses it (the roving list's focus, so the arrow keys go on
  from there) and highlights it briefly (about 2 seconds, a soft tint that
  fades; no motion when reduced motion is on).
- The id comes from `transactions:addManual`'s result (`{ id }`); an edit
  already knows its row.
- Test the pure part (which filters must be cleared for a row to show, if
  that logic is not trivial) and add a `?shot=cash-added` scene showing the
  message, and one with the row highlighted after Show it.
