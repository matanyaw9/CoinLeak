# 52 A new category right from the picker (F109)

## Goal

Owner, 2026-12-05: "In setting a category for a transaction, there should
be a quick option to add a new category quickly, instead of switching to
the categories tab and then to find back the transaction I was dealing
with."

After this spec, every category picker (a transaction row, the bulk bar,
the cash dialog, the rule editor) can make a new category without leaving
it, and the new category is picked at once. One Sonnet agent.

Read first: `AGENTS.md`, this spec,
`src/renderer/src/components/transactions/category-picker.tsx` and its
test, `src/renderer/src/components/categories/category-actions.ts` (the
`create` mutation, `problemText`, `kindLabel`, `KINDS`), how the Categories
page picks a new category's color and emoji, `src/renderer/src/lib/categories.ts`
and `lib/roving.ts`.

**Owns:** `category-picker.tsx`, `category-picker.test.ts`, a new
`src/renderer/src/components/transactions/category-quick-add.tsx` (and its
`.test.ts` for the pure parts), the `picker` section of `strings.ts`, and
the keyboard shortcut list entry. Nothing in main, core or shared: the
`categories:create` channel already does the work and refuses bad input.

## Behavior

1. **The list gets one more row**, last, after "No category": "+ New
   category". While searching, and no category has exactly that name
   (case ignored), it reads `+ New category "Bakery"` and is the row Enter
   picks when nothing else matches. It is part of the arrow-key list like
   every other row (no new Tab stop).
2. **Picking it turns the popover into a short form**, in the same popover
   (no dialog, no page change):
   - **Name**, prefilled with the search text, focused, text selected.
   - **Kind**: Spending / Income / Between my pockets (the existing
     segmented control style), starting on the picker's `preferKind`.
   - **Inside**: "Top level" or any existing category of that kind that may
     hold a child (the new one may be at most level 3, so level 1 and 2
     only), shown as full paths ("Groceries & Shop / Groceries"). Starts on
     "Top level". Changing the kind resets it.
   - Buttons **Create and use** (Enter) and **Back** (Esc goes back to the
     list with the search kept; a second Esc closes as today).
   - Color and emoji: what the Categories page gives a new category (a
     child takes its parent's color family if that is what the page does).
     Do not invent a second rule.
3. **Create and use** calls the existing `create` mutation. On success the
   new category is selected exactly as if the user had clicked it (the
   row's `onSelect`, so the "Always put X in Y?" offer and everything after
   it run as usual), and the picker closes. On a refusal (for example the
   name is taken), the form stays open and shows `problemText(problem)`
   under the name; nothing is selected.
4. While the request runs, the button is disabled and reads "Creating...".

## Keyboard

Arrow keys reach the new row; Enter opens the form; Tab moves Name, Kind,
Inside, Create, Back; Enter in Name creates; Esc goes back. Add to the
shortcut list (Transactions group): "In a category picker, type a new name
and press Enter to make it". No new global key.

## Tests (vitest)

- The pure parts: when the "+ New category" row shows its quoted name (an
  exact match, any case, hides the quote), which categories "Inside" offers
  (kind filter, levels 1 and 2 only, full paths, sorted like the tree), and
  that changing the kind resets "Inside".
- The existing picker tests keep passing; update counts that include the
  new row.

## Acceptance

`npm run check` green. Screenshots: a picker with a search that matches
nothing and the `+ New category "..."` row active, and the form open with
"Inside" set to a group. Add `?shot=pick-new-<text>` if the existing
`?shot=pick-<text>` scene cannot show the form (look at `openFirstPicker`).
Report to `.claude/shots/REPORT.md`.
