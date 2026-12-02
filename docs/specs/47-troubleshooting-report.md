# 47 Troubleshooting log and report (wave 21)

## Goal

F101. When CoinLeak fails for someone, they can hand the owner a report
that helps fix it and holds nothing private. Main writes a small log file;
Settings, About shows a "Troubleshooting report" the user reads in full
before copying or saving it. The app never sends it anywhere. Goes into
0.1.0. Owner, 2026-12-03: the report may name the banks (provider ids).

Two Sonnet agents in parallel; they own different files. The lead already
added the shared contract on `dev`: `diag:*` channels in `src/shared/ipc.ts`,
`ROUTE_NAMES`, `WINDOW_FAILURES`, `TroubleshootingReport`, `ReportSaved` in
`src/shared/types.ts`, and placeholder handlers in `src/main/handlers.ts`.
Do not change those types; ask in your report if you must.

Read first: `AGENTS.md`, REQUIREMENTS section 3 and D11, this spec, then
only the files under your part's Owns and what they import.

## What a log line may hold (the allowlist)

- Time (UTC, ISO), app version, an area (`app`, `ipc`, `sync`, `backup`,
  `security`, `window`, `db`), a fixed event name.
- Numbers: counts and durations only, rounded, never negative.
- Strings only from fixed sets: `ErrorCode`, `SyncStage`, provider id,
  sync mode, IPC channel name, `RouteName`, `WindowFailure`.
- Main's own stack frames only as `index.js:<line>:<col>` (file name
  only, frames inside `out/main`, at most 5).

Never: transaction text, amounts, transaction dates, account or card
numbers, category, rule, note or profile names, rule patterns, file paths,
URLs or host names, window titles, anything typed, or any message text
from a library, the OS or a bank.

## Part A: the log, the report, main wiring (agent `wave21-log`)

**Owns:** new `src/main/log.ts`, new `src/main/report.ts`, their tests,
`src/main/handlers.ts` (only the `diag:*` entries), `src/main/index.ts`,
`ipc.ts`, `sync-service.ts`, `startup.ts`, `security.ts` (only the
`console.warn` line), `sync/browser.ts` and `backup.ts` (only their log
lines, and `SaveKind` gains `report`, `.txt`), `profiles.ts` (only
`OUR_FILE`).

1. `log.ts`: one plain module. `logEvent(area, event, fields?)`. Events are
   a fixed union type. Each field key has a checker in one table (`code`
   is an `ErrorCode`, `provider` a provider id, `stage` a `SyncStage`,
   `route` a `RouteName`, and so on); a number must be finite; a key with
   no checker, or a value that fails it, is written as `key=?`. Writes one
   line to `<dataDir>/coinleak.log` (sync append), and to the console as
   today. Over 1 MB, the file becomes `coinleak.1.log` (the old `.1` goes).
   A failing write never throws. `readLogTail(n)` returns the last n lines
   across both files.
2. Every `console.*` in `src/main` goes through it (12 today). A sync that
   fails logs `sync failed provider= stage=<last stage> code=`. Main's
   `uncaughtExceptionMonitor` and `unhandledRejection` log `app uncaught`
   with frames (see the allowlist); do not change what happens after.
3. `report.ts`: `buildReport(...)` returns plain text: a title line; app
   version, Electron, Chrome, OS name, version (`os.release()`) and arch;
   schema version; profiles (count, demo or not; never names); the open
   profile's counts (transactions outside Trash, categories, rules,
   accounts); each added bank as provider id plus days since its last good
   sync (from `sync_runs`), or "never"; then the last 300 log lines. Pure
   enough to test with a fake log and an in-memory database.
4. Handlers: `diag:report` builds and keeps the text; `diag:copy` writes
   that kept text with Electron's `clipboard`; `diag:save` opens the save
   dialog (default name `CoinLeak report <today>.txt`, in Documents) and
   writes it. `diag:windowError` checks both values against the shared
   lists (else `BAD_REQUEST`) and logs `window failed failure= route=`; at
   most 20 such lines a minute, then one `window dropped n=`.
5. `deleteAllData` also removes the two log files.
6. **Privacy test (acceptance).** Seed a profile with markers in every user
   field: description, memo, note, category name, rule name and pattern,
   profile name, account number, amount 12345.67, a home path with a user
   name. Drive a sync failure (fake scraper throwing an error whose
   message holds markers), a restore failure, an IPC handler throwing
   with markers, and `diag:windowError` with a marker as route. Assert no
   marker, and not `12345.67` or `1234567`, appears in the log file or in
   `buildReport`'s text.
7. `npm run check` green.

## Part B: the window side (agent `wave21-report`)

**Owns:** new `src/renderer/src/components/settings/report-dialog.tsx`,
`about-section.tsx`, `pages/error-page.tsx`, `main.tsx`, a new
`src/renderer/src/lib/window-errors.ts`, `strings.ts` (only an `about`
addition and a new `report` section, `// spec 47`), the shortcut list
entries (`lib/shortcuts.ts` or `keyboard-help.tsx`, whichever holds them),
`.github/ISSUE_TEMPLATE/bug_report.yml`.

1. `window-errors.ts`: `reportWindowFailure(failure)` maps the current
   path to a `RouteName` (`/` is home, unknown is other) and calls
   `diag:windowError`; it swallows its own failure. `main.tsx` adds
   `error` and `unhandledrejection` listeners; `ErrorPage` reports
   `render` once when it shows a crash (not for "not found"). Never send
   the error, its message or its stack.
2. About: a "Troubleshooting report" button, with a one-line hint (what it
   holds, that nothing private is in it, that the app never sends it).
3. The dialog calls `diag:report` and shows the whole text in a read-only,
   monospace, scrollable box (`readOnly` textarea, reachable by Tab),
   with one line above it: "This is everything in the report." Buttons:
   Copy (`diag:copy`, toast "Copied"), Save as file (`diag:save`, toast
   with the file name), Close. Esc closes. Loading and failure states as
   other dialogs do.
4. List the dialog's keys in the `?` shortcuts list under Settings.
5. `bug_report.yml`: an optional field "Troubleshooting report" with the
   steps to get it (Settings, About, Troubleshooting report, Copy) and a
   line that it holds no transactions or amounts.
6. Light test: `reportWindowFailure` maps paths to route names. `npm run
   check` green. Screenshot, light: the dialog open (add `?shot=report`;
   with the placeholder handler it may show its failure state, that is
   fine until merge).

## All parts

- Own worktree, own branch. Do not merge, push or touch `dev`.
  Conventional commits. Keep it simple. No new dependencies.
- **Report** to `.claude/shots/REPORT.md`, at most 30 lines: what you did,
  test counts before and after, anything you could not do, any request for
  a file you do not own.
