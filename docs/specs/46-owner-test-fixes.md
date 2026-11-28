# 46 Owner test fixes: restore parts, new profile, categories (wave 20)

## Goal

The owner's test feedback of 2026-11-27 (`docs/FEATURES.md` F96 to F100,
`docs/BACKLOG.md` "Owner tests, 2026-11-27"). Three Sonnet agents in
parallel; they own different files.

Read first: `AGENTS.md`, this spec, then only the files under your part's
Owns and what they import.

## Part A: restore parts are Transactions, Categories, Rules (agent `wave20-restore`)

F99, owner confirmed 2026-11-28. Today categories always come over (F93),
so "transactions only" and "rules only" still brought the owner's own test
category. Also F97.

**Owns:** `src/core/db/restore.ts` and its test, `src/main/backup.ts` and
its test, `RestoreKeep` and `RestoreCounts` in `src/shared/types.ts` (this
change may rename fields), `src/renderer/src/components/settings/backup-section.tsx`,
`welcome.tsx` (only if the type change needs it), `strings.ts` (only the
`backup` and `restoreChoice` sections, `// spec 46 A`).

1. `RestoreKeep` is `{ transactions, categories, rules }` (budgets travel
   with categories). Main's `checkKeep` refuses with `BAD_REQUEST` when
   nothing is kept, or rules without categories (rules point at them).
2. Core, categories not kept: the restored file ends up with exactly the
   categories a new empty profile gets (`profiles:add`: a fresh database
   after `migrate`), and no budgets (`monthly_budget`, `budgetTotal`).
   Each kept transaction gets the new category of the same name and kind;
   when the defaults hold that name and kind twice, the one whose parent
   has the same name; otherwise it is uncategorized (as an uncategorized
   row is today). Mind `transactions.category_id ... ON DELETE SET NULL`:
   read each row's old category before replacing the table. Search for
   any other stored category id (settings keys, say) and clear or map it.
3. `RestoreCounts` reports `categories: boolean` and `uncategorized:
   number | null` (rows that lost their category; null when categories
   came over or transactions did not).
4. Restore dialog: three tick boxes, Transactions, Categories ("budgets
   included" as its hint), Rules. Ticking Rules ticks Categories and locks
   it, with a short note why; unticking Rules unlocks it. Keyboard as
   today. The done toast names what came over and, when uncategorized > 0,
   says "N transactions arrive uncategorized" (plain words, no ids).
5. F97: the "Back up now" button reads "Export profile"; the row's title
   says export too. Keep the note that the file is not encrypted.
6. F98 moves restoring into Add profile (Part B): remove the Settings row
   "Restore from backup". Keep `RestoreDialog` and `restoreBackup` exported
   with the same props and signature; the Welcome screen keeps its link.
7. Tests: core, heavy (categories kept or not, with and without
   transactions and rules; a row in a default-named category keeps it, a
   row in an own category ends uncategorized and is counted; the own
   category's name is not in the trimmed file's bytes). Main: the two
   refusals. `npm run check` green. Screenshot, light: the dialog with
   Rules ticked and Categories locked (`?shot=backup-choose`).

## Part B: new profile asks how; rename in place (agent `wave20-profiles`)

F98 and F96.

**Owns:** `src/renderer/src/components/layout/profiles-section.tsx`,
`strings.ts` (only the profiles section, `// spec 46 B`).

1. F98: "Add profile" opens one dialog with three ways: "Start empty" (then
   a name, as today), "Restore from a .coinleak file" (then Part A's
   `RestoreDialog`, then `restoreBackup(keep)`, as `welcome.tsx` does; main
   names the profile), and "Try the Demo" (as Add Demo today; when a Demo
   profile exists, shown disabled with a short reason). The three are one
   list on `lib/roving.ts` (Up and Down move, Enter picks, one Tab stop).
   The separate "Add Demo profile" button goes; Reset Demo stays.
2. F96: double-clicking a profile's name turns it into a text box in place
   with the name selected. Enter saves, Esc cancels, clicking away saves.
   A refusal (empty, taken) shows its text under the line and keeps the
   box open. The Rename button opens the same box (the keyboard way); the
   rename dialog goes. The name gets a "Double-click to rename" title.
3. Tests: a small pure test if you add logic worth one (which choice is
   open, say). `npm run check` green. Screenshots, light: the Add profile
   dialog; a name being renamed in place (add a `?shot=` aid like the
   other sections have).

## Part C: category editor parent by keyboard; drag animation (agent `wave20-categories`)

The backlog bug and F100.

**Owns:** `src/renderer/src/components/categories/*`,
`src/renderer/src/pages/categories-page.tsx`, `strings.ts` (only the
`catEdit` and `nested` sections, `// spec 46 C`), CSS for the animation
in the existing stylesheet if needed.

1. **Bug first.** Owner: made "Hi" under Restaurants with Tab and arrows,
   it was saved top level; with the mouse it works. Lead read the code and
   found no cause: `tree-choice.tsx` calls `onChange` on every arrow move
   and on Enter or Space, and Save reads that state. So reproduce it for
   real: build, then drive keys in the built app (memory recipe: edit only
   `out/main/index.js` to run a driver before `capturePage`, CDP
   `Emulation.setFocusEmulationEnabled`, then `webContents.sendInputEvent`;
   rebuild afterwards). Try both ways in: "Add category" then pick
   Restaurants, and the "+" on the Restaurants line. Suspects: arrow keys
   not reaching the list's handler, the keyboard path opening a different
   dialog (a new group sends no parent), Enter submitting before the
   choice lands. Fix the cause; add a test that fails before the fix.
   Report the cause in one or two plain sentences.
2. **F100.** Owner: "Dragging works, just with bad GUI. I think it should
   have a small animation." While dragging over a line, a gap opens under
   it (about 150 ms), indented one level, showing a faint copy of the
   dragged line: that is where it lands. The gap is part of that line's
   drop area, so the pointer over the gap does not change the target (no
   flicker). After a drop (and after the Move dialog, if it comes for
   free) lines slide to their new places instead of jumping; the View
   Transitions API (`document.startViewTransition`, in Electron 45) with
   a `view-transition-name` per line is the simple way. No new
   dependency. With "reduce motion" there is no animation.
3. `npm run check` green. Screenshot, light: mid-drag with the gap
   (`?shot=drag-Bars-Restaurants`).

## All parts

- Own worktree, own branch. Do not merge, push or touch `dev`.
  Conventional commits. Keep it simple.
- **Report** to `.claude/shots/REPORT.md`, at most 30 lines: what you did,
  test counts before and after, anything you could not do, any request for
  a file you do not own.
