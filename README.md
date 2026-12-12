# CoinLeak

**See where your money goes, without giving it to anyone.**

CoinLeak downloads the transactions from your Israeli bank and credit
cards and shows them in clear, friendly charts. Everything stays on your
own computer: no cloud, no account to sign up for, no AI, no ads, no
tracking. And it never asks for your bank password: you log in on the
bank's own page, the same as always.

### [⬇ Download CoinLeak for Windows](https://github.com/matanyaw9/CoinLeak/releases/latest/download/CoinLeak-Setup.exe)

[or for Linux (AppImage)](https://github.com/matanyaw9/CoinLeak/releases/latest/download/CoinLeak.AppImage)

Free and open source. Windows 10 or 11, or any 64-bit Linux. Always the
newest version.

![CoinLeak's Home page: money left this month, and budgets](docs/screenshots/home.png)

<sub>All screenshots show the built-in demo: the numbers are made up.</sub>

## What you get

**How much is left this month, and per day.** The Home page opens with one
sentence: what you have left, for how many days, and about how much that is
a day. Below it, your budgets fill up as you spend.

**Where the money went.** Follow your income as it splits into rent, food,
savings and the rest. Point at any part to see its share, click to look
inside, or jump straight to its transactions.

![Where the money went: income flowing into categories](docs/screenshots/money-flow.png)

**Month by month.** Compare this month with the last year, category by
category, next to your average month.

![Month by month: stacked bars per category, with the average month](docs/screenshots/month-by-month.png)

**Every transaction, sorted for you.** Search, add notes, hide what should
not count, and add cash you spent by hand. Credit card bills are matched
to their purchases, so nothing is counted twice. Pending charges show as
pending until they settle.

![Transactions: a day by day list with categories and accounts](docs/screenshots/transactions.png)

**Categories your way.** Up to three levels (for example Groceries &
Shop, then Groceries, then Weekly shop), each with a monthly budget.
Teach CoinLeak a shop once, and every future purchase there sorts itself.
Every automatic choice is shown and can be undone.

![Categories: a tree of categories, each with a budget](docs/screenshots/categories.png)

**Also:** your data is a file you can keep where you like, a CSV for Excel,
a demo to try things on, light and dark themes, and everything works from
the keyboard (press `?`).

## Install on Windows

1. [Download `CoinLeak-Setup.exe`](https://github.com/matanyaw9/CoinLeak/releases/latest/download/CoinLeak-Setup.exe).
2. Double-click it. Windows shows a blue box, "Windows protected your PC",
   because CoinLeak is a small free project without a paid signing
   certificate. Click **More info**, then **Run anyway**.
3. CoinLeak installs for your Windows user (no admin password needed) and
   opens. Choose **Start new** and say where to keep your file, or **Try
   the demo** to look around first.
4. Press **Sync**. A browser window opens on your bank's login page; log in
   there, and CoinLeak downloads your transactions and closes it.

Sync uses a browser you already have: Chrome, Microsoft Edge (part of
Windows, unless someone removed it), Brave, Vivaldi or Chromium, in that
order. If none is there, install Chrome (free).

**Update:** when a new version is out, an **Update** button appears in
CoinLeak's sidebar. Click it, then **Restart to update**. Your data stays.
Nothing downloads or installs until you click. To check by hand: Settings,
About, **Check for updates**. (Versions before 0.1.3 do not have the
button: download the new installer once and run it over the old one.)

**Uninstall:** in CoinLeak, Settings, **Install and uninstall**; or in
Windows, Settings, Apps, Installed apps, CoinLeak, Uninstall. Your data
stays on the computer in case you come back; to remove it too, first use
Settings, **Delete all CoinLeak data** in CoinLeak, and delete your
`.coinleak` files.

**Your CoinLeak file:** all your money data is one `.coinleak` file, like a
document. CoinLeak opens the last one you used, saves every change by
itself, and the File menu at the bottom of the sidebar has **Open**,
**Start new** and **Save a copy**. Double-clicking a file opens it.

**Several computers:** keep the file in a folder a sync tool already keeps
in step (Syncthing, Dropbox, OneDrive, Google Drive) and open it on each
one. If two computers changed it at once, CoinLeak asks which version to
keep and never silently overwrites one. The file is not encrypted: anyone
who can open it can read your transactions, and a synced folder puts it on
that service's servers too.

CoinLeak saves files only where you pick: it never makes a folder of its
own. (Coming from profiles? The start screen lists them under **Your data
from before**. Save each one as a file in the folder you choose.)

**Check the download (optional):** each release has a `SHA256SUMS.txt`.
In PowerShell, `Get-FileHash .\CoinLeak-Setup.exe` must show the same
code. Every installer is built by GitHub straight from this code, with a
public log.

## Install on Linux

1. [Download `CoinLeak.AppImage`](https://github.com/matanyaw9/CoinLeak/releases/latest/download/CoinLeak.AppImage).
2. Make it runnable: `chmod +x CoinLeak.AppImage`, then double-click it or
   run it. If it says something about FUSE, install your system's `fuse2`
   package (Arch and CachyOS: `sudo pacman -S fuse2`; Ubuntu and Debian:
   `sudo apt install libfuse2`).
3. CoinLeak asks **Install CoinLeak?** Say **Install**: the file moves to
   `~/Applications`, CoinLeak appears in your app launcher and a
   double-click on a `.coinleak` file opens it. No password, and nothing
   outside your home folder changes. If you say **Not now**, it is in
   Settings, **Install and uninstall**, whenever you like.
4. Updates work like on Windows: the **Update** button in the sidebar,
   then **Restart to update**. It replaces the AppImage file in place, with
   no password.

**Uninstall:** Settings, **Install and uninstall**, **Uninstall
CoinLeak...**. It lists exactly what it will remove: the app file, the
launcher entry, the icons and the `.coinleak` file type. Your `.coinleak`
files stay where you saved them, and so do CoinLeak's settings and working
copies (in `~/.config/coinleak`) unless you tick the box to delete them too.

Sync uses your installed Chrome, Chromium or another Chromium browser
(not the Snap one). Your data lives in `~/.config/coinleak/data`.

## Banks and cards

Tested with real accounts: **Discount Bank** and **Cal**.

The other Israeli banks and card companies are in the app too, marked
**Experimental**: they work against test pages, but nobody has confirmed
them with a real account yet. If yours works (or does not), please tell
us: Settings, **Report a bug or an idea**. Settings, About,
**Troubleshooting report** gives a short text with no personal data that
helps us fix it.

## Privacy

- **CoinLeak never asks for your bank password and never stores it.** When
  you press Sync, a browser window opens on your bank's own login page. You
  type your password there, the same as on the bank's website. CoinLeak has
  no password field anywhere. If something that looks like CoinLeak asks
  for your bank password, it is not CoinLeak.
- **Your data does not leave your computer.** The CoinLeak window itself is
  blocked from the internet: no cloud, no AI, no tracking, no ads. Only two
  things go online. The sync browser may only reach your bank's or card
  company's own websites; everything else it tries to load is blocked. (One
  exception: the Isracard, American Express and Behatsdaa login pages need
  Google's "I'm not a robot" check, so for those it may also reach that one
  Google service.) And the update check asks GitHub whether there is a newer
  CoinLeak: it sends nothing about you or your money (GitHub sees your
  internet address, as any website would), may reach only
  GitHub's release files, and you can turn it off in Settings, About.
- **The sync browser starts empty and is thrown away.** Each sync uses a
  fresh browser profile that cannot see your normal browsing, and it is
  deleted as soon as the download ends. It is set to never offer to save
  your password.
- **Where your data lives.** In your `.coinleak` file, where you chose to
  keep it, plus a working copy in `%APPDATA%\CoinLeak\data` on Windows.
  CoinLeak sends it nowhere; a sync tool you point at the folder does.
- **How to delete it.** In CoinLeak, open Settings, then "Danger zone",
  then "Delete all CoinLeak data on this computer". That deletes the
  working copies and logs, not your files: delete those in your file
  manager. To remove every trace, also uninstall CoinLeak (Windows
  Settings, Apps) and then delete the folder `%APPDATA%\CoinLeak`, which
  also holds small window settings such as the theme. Uninstalling alone
  keeps your data.
- On a laptop, turn on disk encryption (BitLocker on Windows). It protects
  your data if the computer is lost or stolen, which CoinLeak cannot do by
  itself.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io),
certificate by [SignPath Foundation](https://signpath.org).
(Applied for in December 2026. Until the project is accepted, Windows
releases are not signed yet.)

- **How a release is made:** only from a version tag on `main`, built by
  GitHub Actions on GitHub's own Windows machine from this repository's
  code, with a public log (`.github/workflows/release.yml`). Nobody builds
  or uploads a release from their own computer.
- **Committers and reviewers:** [matanyaw9](https://github.com/matanyaw9)
  (the project owner). Changes from anyone else, for example pull
  requests, are reviewed by the owner before they are merged.
- **Approvers:** [matanyaw9](https://github.com/matanyaw9). Every release
  is approved by hand before it is signed.
- **Privacy:** see [Privacy](#privacy) above. CoinLeak sends nothing about
  you or your money anywhere. It goes online only when you sync (your
  bank's own websites, in a browser window where you log in yourself) and
  to ask GitHub whether a newer CoinLeak exists, which you can turn off in
  Settings, About. Third-party parts: the bank downloads use
  [israeli-bank-scrapers](https://github.com/eshaham/israeli-bank-scrapers),
  run on your computer and only against your bank's sites; the full list
  of components is in `THIRD-PARTY-NOTICES.md`.
- **Installing and removing:** the installer puts CoinLeak in your Windows
  user's folder (no admin rights), with Start menu and desktop shortcuts,
  and an uninstaller in Windows Settings, Apps. It changes nothing else on
  the system. Your data stays after uninstalling unless you delete it
  first in Settings, "Delete everything".

## Disclaimer

CoinLeak is an unofficial, free, open source project. It is not made by,
for, or with any bank or card company, and none of them support it.
CoinLeak is not financial advice: it only shows what your bank sends.
Numbers can be wrong or missing, so check anything important with your bank.
Use it at your own risk; the software comes with no warranty (see
`LICENSE`).

Only **Discount Bank** and **Cal** have been tested with real accounts. All
other banks and card companies are **experimental**: built from the same
code and tested against fake pages, but not yet confirmed with a real
account. They may fail to sync or miss transactions.


---

## Run it (developers)

You need Node 22.13 or newer (the database uses `node:sqlite`) and, for
syncing, a system Chrome, Chromium or Edge: the sync opens your installed
browser so you log in to the bank yourself.

```bash
git switch dev     # day-to-day work lives on dev; main holds tested work
npm ci
npm run setup      # downloads the Electron binary (install scripts are off)
npm run dev
```

`npm run check` runs types, lint, tests and the build. After pulling new
code, stop `npm run dev` and start it again: a running dev window keeps
the old main process and database code.

## Where to start reading

1. `REQUIREMENTS.md`: what and why, the money model (section 4) and the
   layers (section 7).
2. `docs/ARCHITECTURE.md`: the path of a request, adding a channel, flows
   and `LEDGER_SQL`, migrations, the Demo profile and screenshots.
3. `AGENTS.md`: the rules every change follows.
4. `docs/specs/`: one spec per piece of work, newest last.

### Linux dock icon

GNOME on Wayland shows an app's logo only when a desktop entry for it is
installed. Run this once from the checkout you start CoinLeak from:

```bash
npm run desktop:install
```

It writes `~/.local/share/applications/coinleak-dev.desktop` ("CoinLeak
(dev)", which runs this checkout's `npm run dev`), the icons under
`~/.local/share/icons/hicolor/` and the `.coinleak` file type, for your user
only. It sits beside an installed CoinLeak without touching it. Start it from
the app grid or with `npm run dev`. Run it again if you move the checkout.
`npm run desktop:uninstall` removes it again; the icons and file type stay
while an installed CoinLeak uses them. The icon files live in `build/`
(`scripts/make-icons.sh` renders them from `build/icon.svg`).

## How it is built

- `REQUIREMENTS.md`: what and why, decisions, security model.
- `AGENTS.md`: rules for every contributor, human or AI.
- `docs/RELEASE.md`: how a version is released.
- `docs/specs/`: one spec per piece of work.

## Credits

Design and ideas from [Spent](https://github.com/Shaya16/Spent) by Shaya16
and its fork by matanyaw9 (MIT License). Bank downloads by
[israeli-bank-scrapers](https://github.com/eshaham/israeli-bank-scrapers)
(MIT License, Copyright (c) 2017 Elad Shaham). Files that carry copied or
adapted code say so in their header. The license notices are in
`THIRD-PARTY-NOTICES.md`.

CoinLeak is not connected to these projects, and they do not support it.

## License

MIT, see `LICENSE`.
