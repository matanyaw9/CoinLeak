# CoinLeak: requirements and plan of record

CoinLeak (working title) is a local-only desktop app for Israeli bank and
credit card accounts. You press Sync, log in to your bank yourself in a
browser window, and the app downloads your transactions into its own
database on your computer. Then you categorize them and look at clear,
friendly charts of where the money goes. It works fully offline except for
the moment of syncing.

This file says *what* and *why*. Specs in `docs/specs/` say *how* for one
piece of work each. `AGENTS.md` holds the rules every agent and human
follows. The maintainer keeps working notes (feature list, test lists,
reviews) outside this repo; mentions of them below and in older specs are
history.

Credits: the visual design, money model ideas, and card-bill detection come
from [Spent](https://github.com/Shaya16/Spent) and the matanyaw9 fork, and
the design work in Pocket. Transaction download uses
[israeli-bank-scrapers](https://github.com/eshaham/israeli-bank-scrapers).

## 1. Goals for v1 (the basics)

1. **See all my spending** from my bank and credit cards in one place.
2. **Count every shekel once.** The card bill on the bank statement and the
   card's own purchases are the same money.
3. **Categorize** every transaction quickly, by hand or by a visible rule.
4. **See my tendencies** in beautiful, interactive charts: this month,
   previous months, by category, what changed.
5. **Feel safe**: as safe as logging in to the bank website myself.
6. Eventually **an app anyone could use**: installer, no terminal, no config.

### Not in v1

AI categorization, budgets and targets, investments and savings
pockets, multi-currency accounts, splitting a row, a bank's own CSV file, sharing data between
people, auto-update, mobile. Each can be added later without redesign.

## 2. Decisions log

Change a decision only by editing this table and the affected specs together.

| #   | Decision |
|-----|----------|
| D1  | New independent repo. Spent and Pocket are sources of ideas and code, credited where code is copied. |
| D2  | TypeScript everywhere, strict mode. One language for scraping, logic, database and UI. |
| D3  | Electron desktop app. No local web server, no open port. The window talks to the app over Electron IPC through a fixed list of typed channels (`src/shared/ipc.ts`). The installed app loads its page from files through its own `app:` protocol. Only `npm run dev` starts Vite's live-reload server on localhost:5173 (this computer only); it serves page code, never data, and a normal browser on it gets no data because only the Electron window has the IPC bridge. |
| D4  | Windows, Linux and macOS (spec 60, owner 2026-12-14). Windows and Linux get release downloads; a Mac builds CoinLeak from source with one command (`scripts/install-mac.sh`), because a downloaded app with no paid Apple certificate is blocked. GitHub CI builds, installs and starts the Mac app on every push. |
| D5  | Data lives in one SQLite file the app owns, in the OS user data folder, via Node's built-in `node:sqlite`. No native modules. File is private to the user (0600). |
| D6  | Transactions are downloaded with `israeli-bank-scrapers`, pinned to an exact reviewed version. First banks: Discount (bank) and Cal (cards). More later. |
| D7  | **Self-login.** The user types the bank password into the bank's real login page in a visible browser window. The app never asks for, sees on purpose, stores, or logs a password. Bank 2FA stays on. |
| D8  | The sync browser is a separate Chromium started per sync over a pipe (no debugging port), with a fresh temporary profile that is deleted afterwards, and a request allowlist of the bank's own domains, plus the same CAPTCHA services for every bank (spec 73, `docs/banks/README.md`). |
| D9  | The app window never touches the network: only its own files. Enforced in code and tested. |
| D10 | Money is integer agorot everywhere. Floats exist only at the scraper edge and are converted immediately. |
| D11 | Errors crossing to the window are fixed codes with our own text (`src/shared/errors.ts`). Library and bank error text is never shown, logged, or stored. |
| D12 | Look: Spent's warm buttercream and sage theme, warm dark variant, serif numbers, generous whitespace. React, Tailwind v4, shadcn/ui on base-ui, Recharts. |
| D13 | Categories nest up to three levels; every level is a real category (rows, rules and a budget at any level), the same kind all the way down, and a category's totals include everything under it (owner, 2026-11-25, F69, spec 34). Rules are visible and ordered; a row unticked in a rule's editor is that rule's exception and keeps its category (F71, spec 35). Rows the user categorized by hand are never changed by sync; saving a rule also changes the matching hand-set rows, listed in the editor first (F45). |
| D14 | Untracked card bills stay counted. A bank line that looks like a card bill but matches no tracked card counts as spending and is flagged for review. A line naming the last 4 digits of a synced card is that card's bill even when the amounts differ (owner, 2026-11-25, F75). |
| D15 | Supply chain: exact versions, install scripts off by default, new versions only after a two-week cooldown (Electron security patches excepted), scraper diffs reviewed before upgrade. |
| D16 | Built by AI agents, one spec per agent, each in its own git worktree. The lead (Claude in the main session) writes specs, reviews and merges. |
| D17 | English UI first with all strings in one place, so Hebrew can be added. Transaction text is shown as the bank sends it, with `dir="auto"`. |
| D18 | Releases are built by GitHub Actions on Windows from a `v*` tag on `main` (`.github/workflows/release.yml`), with a build provenance stamp, and go live once every check passes (owner, 2026-12-05; first releases were drafts). A normal release (not a pre-release) with the fixed file name `CoinLeak-Setup.exe`, so one link always gives the newest version. Owner, 2026-12-05. |
| D19 | In-app updates like VS Code (spec 51, F108, owner 2026-12-05; Linux AppImage spec 53, F110): the installed Windows app or Linux AppImage checks GitHub at start and every 4 hours (a Settings switch turns it off), and the user clicks Update, then Restart to update. Nothing downloads or installs without that click. The updater has its own network session that may only reach `github.com` and GitHub's release file hosts. |
| D20 | Send report (spec 71, owner 2026-12-29): the one exception to "nothing leaves the machine". The troubleshooting report (D11 codes and counts) and an optional note go to the project's relay, a Cloudflare Worker that files them as an issue in a private repository, only on the user's click and after the whole text was shown. Never automatically. The app holds no token and the user needs no account. |

## 3. Security model

The bar: using CoinLeak must be no riskier than logging in to the bank
website on this laptop.

| Threat | Rule |
|--------|------|
| Stored or leaked bank password | Never collected (D7). No credential fields, tables or settings exist. |
| Phishing | CoinLeak never shows its own password form. If it ever asks for a bank password, it is not CoinLeak. The only place to type it is the bank's page with its real URL visible. |
| Hijacking the live bank session | Sync browser over a pipe, no debugging port (D8). Browser closed and profile deleted right after download. Never two syncs of one provider at a time; different providers may sync side by side, each in its own browser, profile and allowlist (spec 63). |
| Data sent somewhere | No AI, no telemetry, no remote fonts or images. App window network is blocked (D9). Sync browser may only reach the bank's domains and the CAPTCHA services (Google reCAPTCHA, hCaptcha, Cloudflare Turnstile; the user solves them, spec 73). The updater (D19) may only reach GitHub's release files, sends nothing about the user, and can be turned off. One exception (D20): the report the user sends by clicking Send goes to one fixed address set at build time, through a session that can reach nothing else. |
| Leaks through errors and logs | Fixed error codes (D11). Logs never contain transaction text, amounts, account numbers, or library error messages. No failure screenshots. |
| Another program talking to the app | No server and no port (D3). IPC checks every request comes from our own page. |
| Malicious web content in the window | Sandbox, context isolation, no Node in the page, strict CSP, no navigation, no new windows, no webviews, all permissions denied. Links out: only three fixed GitHub pages (feedback, star, releases), opened in the browser by name; the window never sends an address (`src/main/links.ts`, F27, F28). |
| Data on disk | SQLite file 0600 in a 0700 folder. Full-disk encryption is the user's protection against laptop theft. |
| Malicious dependency | D15. The scraper package is the most trusted piece: pinned and reviewed. |
| Malicious app build | Fuses on packaged builds: no run-as-Node, no `NODE_OPTIONS`, no inspector flags, asar integrity. |

Out of scope: malware already running as the user (it can read the file
and the keyboard either way, same as normal online banking).

## 4. Domain model

Glossary. Use these words in code, UI and docs.

- **Provider**: a bank or card company (`discount`, `visaCal`).
- **Account**: one bank account or one card, from one provider. Cards have a
  `card_mode`: `credit` (all purchases billed once a cycle as one bank line)
  or `debit` (each purchase hits the bank within days as its own line).
- **Transaction**: one row on one account. `amount` in agorot, negative is
  money out. `date` is the purchase or booking date; `processed_date` is
  when a card charge hits the bank. `status` is `pending`, `completed`, or
  `gone` (a pending row a later download no longer contains). A row the
  user trashed keeps its status, gets `trashed_at`, and counts nowhere until
  restored.
- **Category**: a tree up to three levels deep with a kind (`expense`,
  `income`, or `transfer` for money moved to savings or investments),
  emoji and color.
- **Rule**: ordered condition (text, account, amount, direction) to action
  (set category, exclude). First match wins per action.
- **Card bill**: the bank line that pays a card. When that card is tracked,
  the bank line is **internal** and the card's own rows are the spending.
- **Flow**: the derived meaning of a row (`spending`, `income`, `refund`,
  `internal`, `excluded`). Never stored, computed by one function or SQL
  fragment in `src/core` that every query reuses.
- **Sync run**: one download from one provider. Rows remember their run.
- **Debt** (spec 62): money I owe (`i_owe`) or am owed (`owed_to_me`),
  entered by hand: a name, who, a yearly rate (`rate_bp`, basis points) and
  dated changes (more, less, or the balance from a statement). Interest
  never changes a balance by itself. A transaction linked to a debt
  changes it by its own amount.
- **Shared group** (spec 65): a Splitwise group the user imported from its
  export file, kept as an account that never syncs. What others paid is a
  row with the user's share. What the user paid
  is a row with what the others owe, which is less spending, because the
  payment itself already counts; or with only the user's share when they say
  CoinLeak did not track the payment.
- **Needs review**: uncategorized, a possible card bill for an untracked
  card, or a gone row. The review list is the user's inbox.

### Money model (v1)

| flow      | when |
|-----------|------|
| trashed   | the user moved the row to Trash (counts nowhere, restorable) |
| gone      | the bank stopped reporting this pending row (counts nowhere, unless the user chooses Count it anyway: then it counts by the usual rules and stays marked dropped, spec 59) |
| excluded  | the user excluded the row |
| internal  | a bank line matched to a tracked card's bill (or debit charge); a settle-up in a shared group (spec 65) |
| transfer  | a row in a transfer category (savings, investments), or linked to a debt (spec 62): counts as neither spending nor income (spec 14) |
| refund    | money in with an expense category |
| income    | money in, otherwise |
| spending  | money out, otherwise (including untracked card bills, flagged) |

Monthly story: **income minus spending = what was left**. Money moved to
savings is shown next to it, not taken off (owner, 2026-12-13). Pending rows
count and are marked.

## 5. Sync

1. User clicks Sync on a provider.
2. App starts a Chromium with a fresh temporary profile, over a pipe, with
   the bank allowlist active, and opens the bank's login page.
3. User logs in, including 2FA. The app waits for the logged-in page.
4. The scraper's download code runs inside that session.
5. Browser closes, profile is deleted.
6. Rows are normalized (`ScrapedAccount`), deduplicated and saved in one
   database transaction, then card bills are matched and rules run.
7. The window shows what is new.

Timeouts and the user closing the browser end the sync with a fixed error.

**Sync all (spec 63).** One press starts a quick sync of every provider
that is not already syncing, all at the same time, each in its own browser
window. One failing or being cancelled leaves the others running.

**Quick and full (spec 32, F82).** A provider's first sync is full: as far
back as the `syncFrom` setting and the bank allow. After that, Sync is
quick: it asks from the oldest last save among the provider's syncing
accounts minus 60 days, never before `syncFrom`. "Download everything
again" runs a full one. Only pending rows inside what was asked for can
become gone.

### Dedup

Banks report overlapping date ranges, and two identical coffees on the same
day are two rows. Key: `sha256(account | date | amount | description |
installment n/m)` plus a sequence number for identical rows in one download.
A row is new when the download has more copies of a key than the database.
User fields (category, note, excluded, card-bill decisions) are never
overwritten by a sync.

### Pending rows

- A pending row that comes back completed with the same content settles in
  place (status, processed date, identifier).
- **Settle with drift**: a pending row with no exact match pairs with a new
  completed row on the same account with the same description (whitespace
  ignored), same installment and direction, date within 7 days and amount
  within max(10%, 5 ILS). Closest first, one to one. The stored row takes
  the completed values and keeps its user fields; the completed row is not
  added again.
- **Gone**: a pending row inside the download's window that neither matches
  nor settles is marked gone: it counts nowhere and waits in review until
  the user deletes it, counts it anyway (spec 59), or a later download
  brings it back.
- The window starts at the first day the bank really covered (the
  library's own limit plus one day, never earlier), else the account's
  earliest downloaded day. Spec 04 has the details.
- **Foreign pending purchases** have no shekel amount until they settle:
  amount 0, original amount and currency kept, shown as "$50.00, shekel
  amount when it settles". They settle by original amount in the same
  currency. (Spec 06.)
- A Cal download with no pending rows at all marks nothing gone, because
  that usually means Cal's pending request failed. (Spec 06.)

## 6. Screens (v1)

- **Home**: this month's spending and income, spending curve through the
  month vs last month, spending by category (donut or treemap), what
  changed vs last month, last 12 months by category. Every chart is
  hoverable and clicking opens the matching transactions.
- **Transactions**: dense list grouped by day, search and filters, quick
  category picker, bulk select and categorize, needs-review view.
- **Categories**: manage the tree, emoji, colors; rules list and editor.
- **Finance accounts and sync** (was "Money accounts", F77) (named so to tell them apart from the
  computer login): providers, accounts and card mode, last sync,
  Sync buttons with progress.
- **Settings**: theme (system, light, dark), data folder location, Save a copy and CSV export (spec 39, spec 56).
- **CoinLeak files** (spec 56, replaces profiles): CoinLeak opens and edits a `.coinleak` file like a document, so a folder a sync tool keeps in step shares it between computers. It works on a private copy in the data folder and writes the whole file back after changes (never in place), and never overwrites a file another computer changed: the user chooses, and the other version is kept as a copy. The File menu: Start new, Open, Open recent, Save a copy, Export transactions as CSV, Show in folder. CoinLeak never creates a folder or saves a file where the user did not choose: profiles from before are listed on the start screen, and each is saved as a file where the user picks (spec 57). On Linux the AppImage offers to install itself into `~/Applications` and the app launcher, and Settings has an uninstall that removes exactly what the install wrote and never a `.coinleak` file; Windows uses its own installer and uninstaller (spec 58).

## 7. Architecture

```
src/shared    Types, IPC contract, error codes, money helpers. No Node, no DOM.
src/core      Pure logic + database: ledger, dedup, card bills, flows, queries.
              No Electron. Fully unit tested in plain Node.
src/main      Electron main process: window, security, IPC handlers, sync
              (scraper + sync browser). Thin glue over core.
src/preload   The bridge: exposes window.coinleak with an allowlist.
src/renderer  React UI. Calls IPC only. No business rules, no SQL.
```

Rules: the UI never computes money totals itself; core does. Each IPC
channel is one user intention. Migrations are numbered SQL files; shipped
migrations are never edited.

## 8. Milestones

| Wave | Specs | Delivers |
|------|-------|----------|
| 0 | skeleton (done by lead) | Done. Repo, security baseline, IPC contract, database, CI |
| 1 | `01-sync-self-login`, `02-ledger-core`, `03-ui-shell` | Done. Self-login download for Discount and Cal; schema, dedup, card bills, flows, queries; every screen in Spent's look with demo data, including Home charts |
| 2 | `04-pending-lifecycle`, `05-review-and-real-data`, `06-sync-hardening` | Done. Pending rows settle or go gone, review actions, first-run welcome, card mode, real data end to end (Discount verified live) |
| 3 | `07-rules-core`, `08-all-providers`, `09-rules-screen` | Core and first slices done. Rules engine on every sync, Rules page and editor, all 18 providers researched with generic self-login. Left: provider picker in Accounts and Sync, rules from Transactions |
| 4 | `10-money-accounts`, `11-transactions-workbench`, `12-home-charts` | Add any bank from the app, Money accounts, last sync on hover; Trash, right-click menu, rules from rows, card bills hidden by default; category curves, Today button, chart research |
| 5 | `13-rules-v2`, `14-money-flow`, `15-categories-accounts` | Rules with several conditions, known places and starter lists; transfers to savings and the Sankey chart; Empty trash fix; category editor; remove a money account; app icon |
| 6 | `16-periods-home`, `17-transactions-tools`, `18-categories-sync-feel` | Time periods and custom dates, Home charts, Transactions sort and filter, essential or extra tags, new categories, live sync, rules change hand-set rows (F45) |
| 7 | `19-profiles` | Profiles, each its own database; Demo profile on the real core; renderer demo removed |
| 8 | `20-transactions-hand`, `21-find-and-order`, `22-home-left-essentials` | Done. Daily use: select all, notes, manual transactions with a Cash wallet (F46, F48, F8); search and rule order on Categories and Rules (F47, F50); essentials vs extras on charts and money left per day on Home (F49, F51) |
| 9 | `23-delete-and-sync-range`, `24-balance-check`, `25-cleanup` | Done. Trust and safety: delete data and sync range (F52, F53); balance check (F54); code-health cleanup |
| 10 | to write | First public version: installer, bug report and feedback, version and update link, backup export, experimental labels, scraper update routine (F55, F27, F28, F56, F57, F1) |
| 13 | `31-keyboard-and-sort-headers`, `32-card-bills-and-quick-sync`, `33-paid-back-and-small-fixes` | Done, owner tested 2026-11-25. Keyboard shortcuts and sort headers (F66, F80); card bills by card number and a quick sync (F75, F82); paid back for a purchase, investment starter lists, Finance accounts, bigger emojis (F65, F76, F77, F74) |
| 14 | `34-nested-categories`, `35-rule-tick-boxes`, `36-keyboard-lists-and-trash` | Done, merged 2026-11-25, owner to test (`docs/OWNER-TESTS.md` section 10). Nested categories to 3 levels, new defaults, Routine / Treats removed (F69, F70, F72); rule editor tick boxes (F71); arrow keys in lists, Delete and I keys, Trash selection and delete for good (F83 to F86). After the wave 13 code review and its two fixes |
| 15 | `37-budgets-page`, `38-chart-clicks-and-chooser`, `39-backup-and-restore` | Done, merged 2026-11-25 evening, owner to test (`docs/OWNER-TESTS.md` section 11). Budgets page (F73); charts: click-through and the category chooser (F78, F79); backup, restore and CSV export (F56). After the wave 14 review fixes |
| 15b | `40-wave15-round2`, `41-newer-rules-and-restore-choices` | Merged 2026-11-27 night, owner to test (`docs/OWNER-TESTS.md` sections 12, 13). Budgets on Categories (F87), guide lines (F88), tick-box chooser (F91), newer rules win (F92), restore choices (F93); lead: thousands (F89), key A (F90), two-level defaults (F94), wave 15 review fixes |
| 16 | `42-ready-for-windows` | 2026-11-27 night. About in Settings with version, Check for updates, Report a bug, Star (F27, F28 step 1, `app:openLink`); README install and update steps; installer checksums; round 2 review polish |
| 17 | `43-show-all-rule-undo-cleanup` | Merged 2026-11-27. Show all on every chart (F61), exact rule Undo, screenshot hooks. Owner tests section 15 |
| 18 | `44-whole-review-fixes` | Merged 2026-11-27. Whole-code review fixes: exact card-bill Undo, refunds as money back, quit during sync, shared limits, pattern guard. Owner tests section 16 |
| 19 | `45-flow-keys-and-queries-split` | Merged 2026-11-27. Money flow from the keyboard; ledger queries split (pure move). Owner tests section 17 |
| 20 | `46-owner-test-fixes` | Started 2026-11-28. Owner test fixes: restore parts Transactions, Categories, Rules (F99); Export profile (F97); Add profile asks how (F98); rename in place (F96); category parent by keyboard; drag animation (F100) |
| 25 | `56-coinleak-files` | Merged 2026-12-12. CoinLeak files replace profiles (F116): open, work on a copy, save back whole, changes from another computer, File menu, file association, the one-time move from profiles |
| 26 | `57-you-choose-where`, `58-install-uninstall` | Merged 2026-12-13. Data from before saved where the user picks, no automatic folder (owner); AppImage install into the launcher and a clear uninstall; dev and release side by side |
| 27 | `59-count-dropped-anyway` | Merged 2026-12-13. A dropped card charge can be counted anyway, still marked dropped |
| 28 | `60-mac-from-source` | Released 2026-12-14 in 0.2.0 as a beta. CoinLeak on a Mac, built from source with one curl command |
| 29 | `61-card-bills-pair-more` | Merged 2026-12-15. Card bills pair more (7-day debit window, one bill for several cards, temporary line twin), the question says which card and why, a file's rows are rematched once on open |
| 30 | `62-column-filters` | Merged 2026-12-15. A filter on each column header, the header stays on top, filter by amount from and to |
| 30 | `62-debts` | Planned 2026-12-15. Debts page (F58): what I owe and to whom, interest, monthly cost, if unpaid; owed to me; transactions linked to a debt count as neither spending nor income |
| 31 | `63-sync-all` | Built 2026-12-26. Sync all: every provider at the same time, each in its own browser; Y opens the Sync panel |
| 31 | `64-honest-sync-results` | Built 2026-12-26. A login page that answers with an error stays open; an account the bank left out says so |
| 32 | `65-splitwise` | Built 2026-12-26, tested by the owner 2026-12-27. Shared expenses from a Splitwise export, imported from the Sync panel or Finance accounts: its rows are among the others and only the user's share counts; settle-ups count as neither. Part C (without exporting by hand) is not built |
| 32 | `69-whats-new` | Built 2026-12-27. A small window says what is new, once after an update, and again from About |
| 33 | `70-hapoalim-login` | Building 2026-12-30. Bank Hapoalim login seen by the page's own app being ready; a stuck login logs where it stopped |
| 33 | `71-send-report` | Merged 2026-12-30. Send report: the troubleshooting report and a note, on the user's click, through a small relay that files an issue |
| 33 | `72-import-bank-file` | Merged 2026-12-30. Import a bank's or card's own CSV or Excel file: match the columns once per layout, rows already here are skipped |
| 33 | `73-captcha-for-every-bank` | Merged 2026-12-30. reCAPTCHA, hCaptcha and Cloudflare Turnstile allowed for every bank |
| later | | Net worth and investments (F67; a design note first), Hebrew UI, pockets, AI helper (opt-in) |

## 9. Open questions

- Several people on one computer: decided 2026-11-08, each person uses
  their own computer login (the app keeps data per login). No in-app
  accounts for now.
- Which Chromium? **Decided (spec 01): the system's Chrome, Chromium or
  Edge**, kept updated by the OS; `COINLEAK_CHROME` overrides. Windows
  usually has Edge. Without Chrome or Edge, Brave, Vivaldi or Chromium (owner,
  2026-12-05: a user had removed Edge). Linux users install Chromium from
  their package manager.
- Credit card cycle matching tolerance (days, rounding) on real data.
