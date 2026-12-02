# Handoff: CoinLeak
_Last session: 2026-12-03 · branch: dev · last commit: this handoff, after 5c5311b docs: spec 47 troubleshooting log and report_

## Today in one line
Wave 20 closed and pushed from the home server; wave 21 (spec 47, troubleshooting log and report) is being built by two Sonnet agents.

## What we did
- Followed `~/coinleak-next-session.md` (the lead's plan from the owner's PC). Owner approved step 1 and step 2, answered: the report **may name the banks** (provider ids); the release choices (download link, who builds) are asked **later**, when we get there; the everyday loop (step 4) is fine.
- Step 1, wave 20 closed:
  - Opus review of `ceb17ab..4061f5f`: no real bugs. Fixed one nit: `restoredName` in `src/main/backup.ts` ignores case. Left one nit: a user profile named "Demo" plus the Demo profile shows two "Demo" names (harmless).
  - `scripts/dist-win.sh`: Ubuntu keeps `wineserver` in `/usr/lib/x86_64-linux-gnu/wine/`, not on PATH; fixed. `npm run dist:win` now builds `release/CoinLeak-Setup-0.0.1.exe` here; fuses and `app.asar` contents checked as in `docs/RELEASE.md`. No 32-bit wine needed.
  - Screenshot on the server works, Hebrew renders.
  - `npm run check` green: 1371 tests. Pushed `dev` (up to `9c96fda`).
  - `docs/OWNER-TESTS.md` section 18: wave 20 test steps for the owner.
- Step 2 started:
  - `docs/specs/47-troubleshooting-report.md` (F101 in `docs/FEATURES.md`; F96 to F100 marked built, owner to test).
  - Shared contract committed on `dev`: `diag:report`, `diag:copy`, `diag:save`, `diag:windowError` in `src/shared/ipc.ts`; `ROUTE_NAMES`, `WINDOW_FAILURES`, `TroubleshootingReport`, `ReportSaved` in `src/shared/types.ts`; placeholder handlers in `src/main/handlers.ts` (Part A replaces them).
  - Worktrees `.claude/worktrees/wave21-log` (branch `wave21/log`, Part A: log, report, main wiring, privacy test) and `.claude/worktrees/wave21-report` (branch `wave21/report`, Part B: window errors, About dialog, `?` list, bug template). Agents `wave21-log` and `wave21-report` run in herdr tab "builders" on this server (Sonnet, high effort).

## Where we stopped
- `dev` is 1 commit (spec 47 + contract) plus this handoff ahead of `origin/dev`; not pushed, since the placeholder handlers are not useful on their own.
- Both builders were still working at handoff, with no commits yet. Each writes its report to `<worktree>/.claude/shots/REPORT.md`.

## Open questions / decisions for the user
- Owner to test wave 20 on the PC: `docs/OWNER-TESTS.md` section 18 plus 16.1 (must). Still open after that:
  - Home: 8.1 (own), 8.2, 12.7, 12.8, 14.2, 15.1, 16.2, 17.1, 17.2
  - Transactions: 8.4 (cash), 8.5, 10.3, 10.9, 10.10, 10.11, 10.12a, 16.6
  - Categories: 8.3, 10.1, 10.4, 10.5 (own), 12.1 to 12.3, 12.5, 12.6, 14.3 (mouse), 16.4, 10.13c
  - Rules: 8.4 (rule), 10.6, 10.13a and b, 13.1 to 13.3, 15.2, 15.3, 16.5
  - Settings: 12.9, 12.10 (own), 13.5, 14.4, 10.8
  - Later on Windows: 14.6, 16.3. Optional: 8.6, 10.12b.
- Keyboard parent bug: section 18 step 6 asks the owner for the exact keys if it still fails.
- Later, at release: download link (normal release with `CoinLeak-Setup.exe` vs pre-release) and who builds (GitHub Actions on a `v*` tag vs build here). Explain both options in plain words then; lead suggests Actions.
- Not urgent: laptop worktrees, chooser questions, Splitwise (F95).

## Next steps
1. `herdr agent list`: if both `wave21-*` agents are done, read each `.claude/worktrees/wave21-*/.claude/shots/REPORT.md`, run `npm run check` in each worktree, read the diffs against spec 47.
2. Merge `wave21/log` then `wave21/report` into `dev`, `npm run check` after each; one Opus review of the merged round; look at the `?shot=report` screenshot with real handlers.
3. Push `dev`; tell the owner what to try (Settings, About, Troubleshooting report; a forced sync failure shows in it) and add an OWNER-TESTS section.
4. Write the everyday loop into `docs/HOW-WE-WORK.md` (step 4 of `~/coinleak-next-session.md`).
5. Then step 3: release 0.1.0 (ask the owner the two choices, in plain words).

## History
- 2026-12-03: wave 20 reviewed, fixed, pushed from the server; Windows build works here; spec 47 written, wave 21 builders started.
- 2026-12-02: development moved to the home server; wave 20 (2026-11-28) noted here.
- 2026-11-28: wave 20 (spec 46) built and merged, F96 to F100; keyboard parent bug not reproduced; not pushed.
- 2026-11-27 (day): pushed `dev`; owner tested restore, About, category editor, dragging; feedback F96 to F100 and a keyboard bug on the fix list; pushed.
- 2026-11-27 (night into morning): waves 15b to 19 (specs 40 to 45) built by Sonnet agents, merged, five Opus reviews; release prep; Splitwise plan (F95); not pushed.
- 2026-11-25 (evening, night): wave 14 review fixes merged; wave 15 (specs 37 to 39) built, merged, reviewed; owner tested and sent F87 to F94.
- 2026-11-25: Sure comparison; feedback F67 to F86; wave 13 (specs 31 to 33) merged, owner tested, pushed.
- 2026-11-19: whole-code review; 5 fixes merged; dev pushed.
- 2026-11-17: security docs and Windows VM results merged.
- 2026-11-16: shipping plan; Windows VM test passed.
