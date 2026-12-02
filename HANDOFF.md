# Handoff: CoinLeak
_Last session: 2026-12-02 · branch: dev · last commit: this handoff · not pushed to GitHub (dev is 13 ahead of origin/dev)_

## Today in one line
Development moved to the home server `lenovoserver-lan` (`~/Projects/CoinLeak`, branch `dev`). The laptop is now for hand-testing the app and the Windows VM.

## What we did
- 2026-11-28 (a session that wrote no handoff): wave 20, spec 46, built and merged on `dev`: F96 rename a profile in place, F97 "Export profile", F98 Add profile three ways, F99 restore parts Transactions, Categories, Rules (owner confirmed the lead proposal), F100 drag animation. The keyboard parent bug was not reproduced (see Open questions).
- 2026-12-02: set up the server for development:
  - Node 24.22.3 in user space (`~/.local/opt/node`, linked into `~/.local/bin`; no sudo).
  - `dev` copied over the LAN (laptop remote `server` = `lenovoserver-lan:Projects/CoinLeak`), `npm ci`, `npm run setup`.
  - `npm run check` on the server at `4061f5f` (wave 20 included): green, 1371 tests, 1.5 minutes.
  - Claude memory for this project and the user skills (`back-to-business`, `call-it-a-day`, `review-code`) copied to the server.
  - Git name and email set in the server repo. Push to GitHub goes over SSH with a deploy key for this repo only (`~/.ssh/github_coinleak`, `core.sshCommand`); fetch stays HTTPS.

## Where we stopped
- Server and laptop both at this commit on `dev`, 13 ahead of `origin/dev` (wave 20 and this handoff are not on GitHub yet).
- Wave 20 has no Opus review yet (one per round, as usual).
- Waiting on the owner for the server setup (see Next steps 1).
- Merged worktrees under `.claude/worktrees/` on the laptop can still be removed; owner has not answered yet. The server has none.

## Open questions / decisions for the user
- **Keyboard parent bug:** not reproduced. Did the owner type the name and press Enter before picking a parent? (Enter creates at once, at top level.)
- **First release:** 0.1.0 as an unsigned GitHub pre-release with `docs/release-notes-0.1.0.md`. Lead suggests a short owner test list before it: the wave 20 fixes plus 16.1 (must); the rest after.
- **Chooser:** "Other in <group>" line later? Keep both "Top 5 / All spending" and "Clear all"?
- **Splitwise (F95):** four decisions at the end of `docs/research/splitwise.md` (after v1).
- **Worktrees:** delete the merged ones under `.claude/worktrees/` on the laptop?

## Next steps
1. Owner finishes the server setup:
   - Run once on the server (needs their password): `sudo apt install -y libgtk-3-0t64 libgbm1 libasound2t64 libatspi2.0-0t64 fontconfig fonts-noto-core wine`. Then the lead checks a screenshot and `npm run dist:win` there; wine may also need 32-bit support.
   - Add the server's deploy key on GitHub (repo Settings, Deploy keys, "Allow write access"). Then `git push` from the server works.
   - Start Claude on the server in `~/Projects/CoinLeak` (a session opened before 2026-12-02 does not see the copied skills and memory).
2. On the server: one Opus review of wave 20, fix findings, push `dev`.
3. Owner tests the wave 20 fixes on the laptop (`git pull server dev`, or from GitHub after step 2, then `npm run dev`), plus 16.1. The rest of `docs/OWNER-TESTS.md` stays open:
   - Home: 8.1 (own), 8.2, 12.7, 12.8, 14.2, 15.1, 16.2, 17.1, 17.2
   - Transactions: 8.4 (cash), 8.5, 10.3, 10.9, 10.10, 10.11, 10.12a, 16.1 (must), 16.6
   - Categories: 8.3, 10.1, 10.4, 10.5 (own), 12.1 to 12.3, 12.5, 12.6, 14.3 (mouse), 16.4, 10.13c
   - Rules: 8.4 (rule), 10.6, 10.13a and b, 13.1 to 13.3, 15.2, 15.3, 16.5
   - Settings: 12.9, 12.10 (own), 13.5, 14.4, and 10.8 (Tab out of lists)
   - Later on Windows: 14.6, 16.3. Optional: 8.6, 10.12b.
4. Then merge `dev` into `main` and the 0.1.0 release (`docs/RELEASE.md`), built on the server: optional gitleaks scan, `npm run dist:win`, tag, draft pre-release, Windows VM re-run on the laptop (14.6, 16.3), publish for the friend.
5. Later: the rest of `docs/BACKLOG.md`; Splitwise after v1 and the owner's decisions.

## History
- 2026-12-02: development moved to the home server; wave 20 (2026-11-28) noted here.
- 2026-11-28: wave 20 (spec 46) built and merged, F96 to F100; keyboard parent bug not reproduced; not pushed.
- 2026-11-27 (day): pushed `dev`; owner tested restore, About, category editor, dragging; feedback F96 to F100 and a keyboard bug on the fix list; pushed.
- 2026-11-27 (night into morning): waves 15b to 19 (specs 40 to 45) built by Sonnet agents, merged, five Opus reviews, all findings fixed or on the backlog; release prep (scan, notes, trial build); Splitwise plan (F95) in a side session; not pushed.
- 2026-11-25 (evening, night): wave 14 review fixes merged; wave 15 (specs 37 to 39) built, merged, reviewed; owner tested and sent F87 to F94; not pushed.
- 2026-11-25 (overnight, morning-lead): wave 13 code review and its two fixes; wave 14 (specs 34 to 36) merged; not pushed.
- 2026-11-25: Sure comparison; feedback F67 to F86; wave 13 (specs 31 to 33) merged, owner tested, pushed.
- 2026-11-23: F66 keyboard shortcuts requested.
- 2026-11-19: whole-code review; 5 fixes merged; dev pushed.
- 2026-11-18: wave 12, Saved or overspent bars (spec 30, F62).
- 2026-11-17: security docs and Windows VM results merged.
- 2026-11-16: shipping plan; Windows VM test passed.
