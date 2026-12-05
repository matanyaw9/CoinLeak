# Handoff: CoinLeak
_Last session: 2026-12-03 (night) · branch: dev · last commit: this handoff · pushed to origin/dev_

## Today in one line
Wave 21 (spec 47, troubleshooting log and report, F101) built, merged, reviewed and pushed; the everyday loop is in `docs/HOW-WE-WORK.md`.

## What we did
- Two Sonnet builders (herdr tab "builders", now closed) finished spec 47 A (`src/main/log.ts`, `src/main/report.ts`, privacy test `src/main/privacy.test.ts`) and B (`report-dialog.tsx`, `lib/window-errors.ts`, About button, `?` list, bug template). Merged into `dev`, worktrees and branches removed.
- Lead (Opus) review of the merged round: allowlist logger and report are sound; sync failure logs the stage before "failed". Removed the unused `timingLine`. No other findings.
- `npm run check` green: 1422 tests. Screenshot of the report dialog on Demo looks right.
- `docs/HOW-WE-WORK.md`: "The everyday loop" section. `docs/OWNER-TESTS.md` section 19 for wave 21. F101 built.
- Earlier the same day: wave 20 closed and pushed; `scripts/dist-win.sh` fixed for Ubuntu's wineserver path; Windows build works here.

## Where we stopped
- `dev` pushed, clean. Nothing half-done.

## Open questions / decisions for the user
- Owner tests on the PC: `docs/OWNER-TESTS.md` sections 18 (wave 20), 19 (wave 21) and 16.1 (must). Still open after that:
  - Home: 8.1 (own), 8.2, 12.7, 12.8, 14.2, 15.1, 16.2, 17.1, 17.2
  - Transactions: 8.4 (cash), 8.5, 10.3, 10.9, 10.10, 10.11, 10.12a, 16.6
  - Categories: 8.3, 10.1, 10.4, 10.5 (own), 12.1 to 12.3, 12.5, 12.6, 14.3 (mouse), 16.4, 10.13c
  - Rules: 8.4 (rule), 10.6, 10.13a and b, 13.1 to 13.3, 15.2, 15.3, 16.5
  - Settings: 12.9, 12.10 (own), 13.5, 14.4, 10.8
  - Later on Windows: 14.6, 16.3. Optional: 8.6, 10.12b.
- Release 0.1.0, two choices explained to the owner in the morning message (see `~/coinleak-next-session.md` step 3): download link (A: normal release, one fixed link `CoinLeak-Setup.exe`; B: pre-release, pick from the Releases page) and who builds (a: GitHub Actions on a `v*` tag, owner clicks Publish; b: build on the server, upload from the PC). Lead suggests A and a.
- Keyboard parent bug: OWNER-TESTS 18.6 asks for the exact keys if it still fails.
- Nit left: a user profile named "Demo" plus the Demo profile shows two "Demo" names.
- Not urgent: laptop worktrees, chooser questions, Splitwise (F95).

## Next steps
1. Hear the owner's test results (sections 18, 19, 16.1); fix what broke.
2. Ask the two release choices; then do step 3 of `~/coinleak-next-session.md` (Actions workflow if (a), README download line, `docs/RELEASE.md`, version 0.1.0, tag, draft, Windows VM re-run 14.6 and 16.3, publish).

## History
- 2026-12-03 (night): wave 21 (spec 47) built by two Sonnet agents, merged, reviewed, pushed; everyday loop documented.
- 2026-12-03: wave 20 reviewed, fixed, pushed from the server; Windows build works here; spec 47 written.
- 2026-12-02: development moved to the home server; wave 20 (2026-11-28) noted here.
- 2026-11-28: wave 20 (spec 46) built and merged, F96 to F100; keyboard parent bug not reproduced.
- 2026-11-27 (day): pushed `dev`; owner tested restore, About, category editor, dragging; feedback F96 to F100.
- 2026-11-27 (night into morning): waves 15b to 19 (specs 40 to 45) built by Sonnet agents, merged, five Opus reviews; release prep; Splitwise plan (F95).
- 2026-11-25 (evening, night): wave 14 review fixes merged; wave 15 (specs 37 to 39) built, merged, reviewed; owner tested and sent F87 to F94.
- 2026-11-25: Sure comparison; feedback F67 to F86; wave 13 (specs 31 to 33) merged, owner tested, pushed.
- 2026-11-19: whole-code review; 5 fixes merged; dev pushed.
- 2026-11-16: shipping plan; Windows VM test passed.

## 2026-12-05 evening: stopped at the usage limit

- Released and live: 0.1.0, 0.1.2 (0.1.1 draft deleted). On `dev`, not released yet:
  Mastercard spelling (double counting), savings wording, spec 51 docs and
  release.yml (now publishes live with latest.yml; do not tag until spec 51 is merged).
- Spec 51 (in-app updates) half built on branch `wave23/updates`
  (worktree `.claude/worktrees/wave23-updates`, herdr builders tab): main side
  committed (165fc99), renderer side not started, `npm run check` not run. See
  that worktree's `.claude/shots/REPORT.md` for the exact plan of what is left.
- Next: finish the renderer (sidebar Update button, U key, About switch, shot
  scenes), check, review, merge, build locally to see latest.yml, release 0.1.3.
- Friend's PC: Smart App Control blocks updates; waiting on the read-only
  diagnostic prompt results. Code signing (SignPath / Azure) to look into.
