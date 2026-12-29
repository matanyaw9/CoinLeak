# Making a Windows build

CoinLeak ships to Windows as one unsigned installer,
`CoinLeak-Setup.exe`, built by GitHub on Windows when a version is tagged
(`.github/workflows/release.yml`; a Linux build with wine also works, spec 29). There is
no auto-updater (F28): a new version is a new installer, installed over the
old one. Data in `%APPDATA%\CoinLeak\data` stays.

## Build it yourself (on Linux, for testing)

You need the normal developer setup (`npm ci`, `npm run setup`) and `wine`
(the `wine` package of your distribution).

```bash
npm run dist:win
```

This builds the app (`npm run build`), then runs `electron-builder`
with `electron-builder.yml`. The first run downloads the Windows Electron
zip and the NSIS tools into `~/.cache/electron-builder/`.

Why wine: making the NSIS uninstaller on Linux means running one small
Windows program. `scripts/dist-win.sh` gives wine its own folder
(`~/.cache/coinleak-wine`, or `COINLEAK_WINEPREFIX`), created once with the
Mono and Gecko install prompts turned off, so it never touches `~/.wine`.
Never run the built installer under wine.

No extra install step: electron-builder needs no install scripts, and the
app has no native modules to rebuild (`node:sqlite` is built into
Electron). Puppeteer's browser download never runs (install scripts are off
in `.npmrc`); the app always uses a browser already installed (Chrome,
Edge, Brave, Vivaldi or Chromium).

## Check it

- The output is `release/CoinLeak-Setup.exe`.
  `release/` is in `.gitignore`: never commit it.
- Fuses (REQUIREMENTS section 3) on the packaged app:

  ```bash
  npx @electron/fuses read --app release/win-unpacked/CoinLeak.exe
  ```

  RunAsNode, EnableNodeOptionsEnvironmentVariable and
  EnableNodeCliInspectArguments must be Disabled;
  EnableEmbeddedAsarIntegrityValidation and OnlyLoadAppFromAsar Enabled.
- What ships: `npx @electron/asar list release/win-unpacked/resources/app.asar`
  shows `out/`, `build/icon.png`, `package.json` and production
  `node_modules/` only.

## The Mac

A release holds no Mac file. A Mac user builds CoinLeak with
`scripts/install-mac.sh` (spec 60), which takes whatever `main` holds at that
moment, not the latest tag. So `main` must always build and run on a Mac: CI
installs it with the script on every push. A Mac build made by the script is
marked as a release (no "dev" mark) and never updates itself.

## What the person installing sees

The installer has no code-signing certificate, so Windows SmartScreen warns
before it runs:

1. A blue box says "Windows protected your PC".
2. Click "More info".
3. Click "Run anyway".

The installer then runs without more questions: it installs for that
Windows user only (no admin prompt), adds CoinLeak to the Start menu and the
desktop, and opens it. Uninstall from Settings, Apps; it keeps the data
folder.

## Publish a version (GitHub Releases)

Releases come from tagged versions on `main`, never from every push (F28).
GitHub builds them (owner, 2026-12-05): the build runs on GitHub's own
Windows machine from the tagged commit, with a public log, and gets a
build provenance stamp, so anyone can check the installer came from this
code. Installed apps (Windows, and the Linux AppImage since spec 53) find
new versions themselves (spec 51, F108): they read
`latest.yml` (Linux: `latest-linux.yml`) from the newest release and offer an
Update button. A release builds on Windows, then Linux, and goes public only
once both files are uploaded; a failed step leaves a hidden draft.

The download link never changes and always gives the newest version:
`https://github.com/matanyaw9/CoinLeak/releases/latest/download/CoinLeak-Setup.exe`.
It only works for a normal release, so never tick "Set as a pre-release".

1. `dev` is tested by the owner and merged into `main`.
   With something new to tell, "What's new" is changed too (spec 69).
2. Set the version in `package.json` and `package-lock.json`
   (`npm version 0.1.0 --no-git-tag-version`), commit `chore: version 0.1.0`
   on `main`. `docs/release-notes-0.1.0.md` must exist: the workflow uses
   it as the release text.
3. Re-run the secrets scan: no real data, keys or personal details in
   the files or history going out.
4. `git tag v0.1.0`, then push `main` and the tag.
5. GitHub, Actions, "Release": it checks the tag matches `package.json` and
   is on `main`, runs `npm run check`, builds, checks the fuses and what
   ships, writes `SHA256SUMS.txt`, stamps the provenance and makes a
   release with the installer, the checksum and `latest.yml`, **live at
   once** (owner, 2026-12-05). About 15 minutes.
6. In the Windows VM, update the installed app from inside it (Update, then Restart to
   update) and check Settings, About shows the new version. Before a big
   version, also try a fresh install in the Windows VM.

If the workflow fails before its last step, nothing is published: fix on `dev`, merge to `main`,
delete the tag (`git tag -d v0.1.0`, `git push origin :v0.1.0`), and tag
again.

To check a download on Windows (PowerShell):
`Get-FileHash .\CoinLeak-Setup.exe` must match the line in
`SHA256SUMS.txt`. With the GitHub CLI, `gh attestation verify
CoinLeak-Setup.exe --repo matanyaw9/CoinLeak` checks the provenance stamp.

## Send report

The **Send report** button (spec 71) posts to a small relay the project runs,
`relay/report-worker/`. Its `README.md` says how to deploy it. Release builds
get the address from the repository variable `COINLEAK_REPORT_URL` (GitHub,
Settings, Secrets and variables, Actions, Variables), which
`.github/workflows/release.yml` passes to the build. Set it before tagging:
without it the release is built all the same, with the button greyed out
("Sending is not set up in this build."). Forks and local builds are like
that unless they set the variable in their environment.
