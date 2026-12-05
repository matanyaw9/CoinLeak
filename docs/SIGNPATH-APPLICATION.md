# SignPath Foundation application (draft)

Draft answers for <https://signpath.org/apply>, free code signing for
open-source projects. Their form only loads in a browser, so its exact
fields were not visible when this was written (2026-12-05): copy the
matching answer into each field. Conditions: <https://signpath.org/terms>.

## Before you submit (owner)

- [ ] Two-factor login is on for your GitHub account (they require it for
      every team member, on GitHub and later on SignPath).
- [ ] The README on `main` has the "Code signing policy" section (it is on
      `dev`; the lead puts it on `main`).
- [ ] You agree that **every release waits for your one click** in SignPath
      before it is signed (their rule: "Every release needs manual approval
      for signing"). Releases then go live after that click, not on their own.
- [ ] You accept that Windows shows **"SignPath Foundation"** as the
      publisher, not your name (their rule: the certificate is issued to
      them).

## Answers

**Project name:** CoinLeak

**Repository:** https://github.com/matanyaw9/CoinLeak

**Homepage / download page:** https://github.com/matanyaw9/CoinLeak (README),
releases at https://github.com/matanyaw9/CoinLeak/releases

**License:** MIT (OSI-approved), for the whole project. No proprietary
components; third-party parts are open source and listed in
`THIRD-PARTY-NOTICES.md`.

**Short description:**
CoinLeak is a free, local-only personal finance app for Israeli bank and
credit card accounts. It downloads your transactions into a database on
your own computer and shows where your money goes, with categories,
budgets and charts. There is no cloud, no account and no telemetry, and it
never asks for or stores bank passwords: the user logs in on the bank's
own web page.

**What will be signed:** the Windows installer `CoinLeak-Setup.exe` (an
NSIS installer made by electron-builder) and the application files it
installs (`CoinLeak.exe` and its Electron runtime files). Windows x64.

**Platform / technology:** Electron desktop app, TypeScript, React,
SQLite (built into Node).

**Build system:** GitHub Actions on a GitHub-hosted Windows runner,
started only by a version tag on `main`
(`.github/workflows/release.yml`). The workflow checks out the tagged
commit, installs locked dependencies (`npm ci`, install scripts off),
runs the full test suite, builds, checks what ships, writes checksums,
adds a GitHub build provenance attestation and publishes the release.
Actions are pinned by commit hash. No release is ever built or uploaded
from a personal computer.

**Is the project released?** Yes: public releases since 0.1.0
(December 2026), currently 0.1.5, with an in-app updater that installs
new versions only when the user clicks Update.

**Is it actively maintained?** Yes: several releases a week during
December 2026, an open issue tracker, and a changelog in each release's
notes.

**Team and roles:** one maintainer, matanyaw9, who is author, reviewer
and approver. Outside pull requests are reviewed by the maintainer before
merging. Two-factor authentication is on for the GitHub account.

**Code signing policy:** the "Code signing policy" section of the README,
https://github.com/matanyaw9/CoinLeak#code-signing-policy

**Privacy:** the "Privacy" section of the README. The app transfers no
user data anywhere. It goes online only (1) when the user presses Sync,
in a separate browser window limited to the bank's own websites where the
user logs in, and (2) to check GitHub Releases for a newer version, which
the user can turn off in Settings.

**Why signing is needed:** Windows Smart App Control blocks the unsigned
installer, and even the installed app, on new Windows 11 computers, so
users have to switch off a security feature to use it. A signature lets
them keep it on.

**Anything that could look like a hacking tool?** No. The bank download
library (israeli-bank-scrapers, MIT) automates the user's own logged-in
session on their own bank's website to read their own transactions. It
does not scan, attack or bypass anything, and CoinLeak never sees the
password.
