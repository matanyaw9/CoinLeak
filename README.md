# CoinLeak

**See where your money goes, without giving it to anyone.**

CoinLeak downloads the transactions from your Israeli bank and credit
cards and shows them in clear charts. Everything stays on your computer:
no cloud, no sign-up, no AI, no ads, no tracking. It never asks for your
bank password: you log in on the bank's own page, as always.

### [⬇ Download for Windows](https://github.com/matanyaw9/CoinLeak/releases/latest/download/CoinLeak-Setup.exe) · [Download for Linux (AppImage)](https://github.com/matanyaw9/CoinLeak/releases/latest/download/CoinLeak.AppImage)

Free and open source. Windows 10 or 11, 64-bit Linux, or a Mac (beta,
[built on your Mac with one command](#install)).

| Light | Dark |
| --- | --- |
| ![Home in the light theme](docs/screenshots/home-light.png) | ![Home in the dark theme](docs/screenshots/home-dark.png) |

<sub>All screenshots show the built-in demo: the numbers are made up.</sub>

## What you get

- **How much is left this month**, and about how much that is per day.
  Budgets fill up as you spend.
- **Where the money went**: income splitting into rent, food, savings and
  the rest. Click any part to look inside.
- **Month by month**, category by category, next to your average month.
- **Every transaction sorted for you.** Search, notes, cash you add by
  hand. Card bills are matched to their purchases, so nothing counts twice.
- **Categories your way**, up to three levels, each with a budget. Teach
  CoinLeak a shop once and it sorts every later purchase there. Every
  automatic choice is shown and can be undone.
- **Your data is one `.coinleak` file**, like a document, saved where you
  choose. Light and dark themes. Everything works from the keyboard
  (press `?`).

![Where the money went](docs/screenshots/money-flow-dark.png)
![Month by month](docs/screenshots/month-by-month-light.png)
![Transactions](docs/screenshots/transactions-light.png)
![Categories with budgets](docs/screenshots/categories-dark.png)

## Install

**Windows:** run `CoinLeak-Setup.exe`. If Windows says "Windows protected
your PC" (CoinLeak has no paid signing certificate yet), click **More
info**, then **Run anyway**. No admin password needed.

**Linux:** `chmod +x CoinLeak.AppImage` and run it. CoinLeak offers to
install itself: it moves to `~/Applications` and appears in your app
launcher. If it mentions FUSE, install `fuse2` (Arch, CachyOS) or
`libfuse2` (Ubuntu, Debian).

**On a Mac (beta)** (macOS 13 or newer): you build CoinLeak on your own Mac, with
one command. A Mac blocks a downloaded app that has no paid Apple
certificate, and does not block one it built itself. The Mac version is a beta:
it passes every test on GitHub's Macs but is new on real ones, so please
[report anything odd](https://github.com/matanyaw9/CoinLeak/issues).

1. Install [Node LTS](https://nodejs.org), and Apple's command line tools
   (they bring git): `xcode-select --install`. For Sync you also need
   Chrome, Edge, Brave, Vivaldi or Chromium: Safari alone is not enough.
2. Run this in Terminal:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/matanyaw9/CoinLeak/main/scripts/install-mac.sh | bash
   ```

It downloads the code, builds it (a few minutes) and puts CoinLeak in the
Applications folder in your home folder. CoinLeak itself needs no admin
password. **To update,** run the command again. **To uninstall,** quit CoinLeak and run
`curl -fsSL https://raw.githubusercontent.com/matanyaw9/CoinLeak/main/scripts/install-mac.sh | bash -s uninstall`.
It asks before deleting CoinLeak's data folder
(`~/Library/Application Support/coinleak`); your `.coinleak` files stay.

Rather not pipe a script into bash?
[Read it](scripts/install-mac.sh), or do the same by hand:

```bash
git clone --depth 1 https://github.com/matanyaw9/CoinLeak.git
cd CoinLeak
npm ci --engine-strict=false
npm run setup
COINLEAK_RELEASE=1 npm run dist:mac
mkdir -p ~/Applications && ditto release/mac*/CoinLeak.app ~/Applications/CoinLeak.app
```

To update by hand, quit CoinLeak, delete the old app
(`rm -rf ~/Applications/CoinLeak.app`), run `git pull` and repeat from
`npm ci`. To uninstall, delete the app and the `CoinLeak` folder.

Then choose **Start new** and pick where to save your file (or **Try the
demo**), and press **Sync**: your bank's login page opens in a browser
window, you log in, and CoinLeak downloads your transactions. Sync uses a
browser you already have (Chrome, Edge, Brave, Vivaldi or Chromium).

**Updates:** an **Update** button appears in the sidebar when a new version
is out. Nothing downloads until you click. Your data stays.

**Uninstall:** Settings, **Install and uninstall**. On Linux it lists
exactly what it removes; on Windows it opens Windows' own uninstaller.
Your `.coinleak` files always stay.

## Your file

![The File menu](docs/screenshots/file-menu-dark.png)

All your money data is one `.coinleak` file. CoinLeak opens the last one
you used and saves every change by itself. The File menu (bottom left)
has Start new, Open, Open recent, Save a copy, Export as CSV and Show in
folder.

To use it on several computers, keep the file in a folder a sync tool
keeps in step (Syncthing, Dropbox, OneDrive, Google Drive). If two
computers change it at once, CoinLeak asks which version to keep and
never silently overwrites one. The file is not encrypted: a cloud folder
puts it on that service's servers.

## Privacy

- **No bank password, ever.** You type it on your bank's own page. If
  something that looks like CoinLeak asks for it, it is not CoinLeak.
- **Nothing leaves your computer.** The CoinLeak window is blocked from
  the internet. The sync browser may only reach your bank's or card
  company's own websites (the Isracard, Amex and Behatsdaa logins also
  need Google's "I'm not a robot" check). The update check asks GitHub
  whether a newer version exists and sends nothing about you; you can turn
  it off in Settings.
- **The sync browser starts empty** and is deleted after each sync.
- **Where your data lives:** in your `.coinleak` file, plus a working copy
  in `%APPDATA%\CoinLeak` (Windows), `~/.config/coinleak` (Linux) or
  `~/Library/Application Support/coinleak` (Mac).
  Settings, **Delete all CoinLeak data** removes the working copies; delete
  your files yourself.
- Turn on disk encryption (BitLocker on Windows, FileVault on a Mac) on a
  laptop.

## Banks and cards

Tested with real accounts: **Discount Bank** and **Cal**. The other Israeli
banks and card companies are in the app as **Experimental**: they work
against test pages but are not yet confirmed with a real account. If yours
works or not, tell us: Settings, **Report a bug or an idea**.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io),
certificate by [SignPath Foundation](https://signpath.org) (applied for in
December 2026; until then Windows releases are unsigned).

- **Releases** are built only from a version tag on `main`, by GitHub
  Actions from this repository, with a public log
  (`.github/workflows/release.yml`). Nobody uploads a build from their own
  computer.
- **Committers, reviewers and approvers:**
  [matanyaw9](https://github.com/matanyaw9). Outside changes are reviewed
  before merging, and every release is approved by hand.
- **Privacy:** see above. Bank downloads use
  [israeli-bank-scrapers](https://github.com/eshaham/israeli-bank-scrapers),
  run on your computer against your bank's sites only. All components are
  listed in `THIRD-PARTY-NOTICES.md`.
- **Installing and removing:** per user, no admin rights, Start menu and
  desktop shortcuts, and an uninstaller. Nothing else on the system
  changes.

## Disclaimer

CoinLeak is an unofficial, free, open source project, not made by or with
any bank or card company. It is not financial advice and shows only what
your bank sends: check anything important with your bank. No warranty
(see `LICENSE`).

## For developers

Node 22.13 or newer, and Chrome, Chromium or Edge for syncing.

```bash
git switch dev
npm ci
npm run setup        # fetches the Electron binary (install scripts are off)
npm run dev
```

- `npm run check`: types, lint, tests and build.
- `npm run dist:linux` / `npm run dist:win`: build an AppImage / installer
  into `release/`. Builds you make yourself show "dev" and their commit,
  and never update themselves.
- `npm run desktop:install` adds "CoinLeak (dev)" to your Linux app
  launcher and the `.coinleak` file type; `npm run desktop:uninstall`
  removes it.

Start reading at `REQUIREMENTS.md` (what and why), `docs/ARCHITECTURE.md`,
`AGENTS.md` (the rules every change follows) and `docs/specs/`.
Releases: `docs/RELEASE.md`.

## Credits and license

Design and ideas from [Spent](https://github.com/Shaya16/Spent) by Shaya16
(MIT). Bank downloads by
[israeli-bank-scrapers](https://github.com/eshaham/israeli-bank-scrapers)
(MIT, Copyright (c) 2017 Elad Shaham). Notices are in
`THIRD-PARTY-NOTICES.md`. These projects are not connected to CoinLeak.

CoinLeak is MIT licensed, see `LICENSE`.
