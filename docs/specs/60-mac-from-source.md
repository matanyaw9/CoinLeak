# Spec 60: CoinLeak on a Mac, built from source with one command

Owner, 2026-12-14: a version that runs on a Mac, installed by cloning and
building, or with one `curl` command. The Mac version is release 0.2.0.

Why from source: a Mac blocks a downloaded app that is not signed and
notarized with a paid Apple certificate ("damaged" or "cannot be
verified"). An app built on the Mac itself, from files fetched with git,
curl and npm, carries no quarantine mark and opens normally. So CoinLeak
for Mac is built on the user's Mac by a short, readable script.

Read first: `AGENTS.md`, `electron-builder.yml`, `src/main/index.ts`
(single instance, `fileFromArgs`, `waitingFile`, `openAtStartup`),
`src/main/documents.ts` (`fileFromArgs`), `src/main/updates.ts`,
`src/main/install.ts` (Linux install, for the style of a trusted
uninstall), `src/main/sync/find-browser.ts`,
`src/renderer/src/components/settings/about-section.tsx` (`testBuild`),
`.github/workflows/ci.yml`, README "Install".

## Owns

New `scripts/install-mac.sh`. New `src/main/mac.ts` with `mac.test.ts`
(pure parts: the menu template, the open-file helper). Wiring in
`src/main/index.ts` (darwin only). `src/main/sync/find-browser.ts` and its
test. `electron-builder.yml` (a `mac:` section). `package.json` (a
`dist:mac` script only). `.github/workflows/ci.yml`. `about-section.tsx`
and its test, `src/renderer/src/strings.ts` (new keys). `README.md` (a "On a
Mac" part of Install). New `docs/release-notes-0.2.0.md`. `docs/RELEASE.md`
(one paragraph on the Mac).

No new dependencies.

## Build

1. **`npm run dist:mac`**: `npm run build && electron-builder --mac --dir
   --publish never`, for the Mac's own chip (arm64 or x64). With
   `COINLEAK_RELEASE=1` it is a release build. `electron-builder.yml` gets a
   `mac:` section: category `public.app-category.finance`, the icon from
   `build/icon.png` (512 px; electron-builder makes the .icns), ad-hoc
   signing (`identity: "-"`, so it runs on Apple Silicon), the existing
   fuses and `fileAssociations` (the .coinleak type and role Editor). Check
   what electron-builder 26 needs for ad-hoc signing with fuses; the result
   must pass `codesign --verify --deep --strict`.

2. **Double-click a .coinleak file.** On a Mac the file comes through
   `app.on("open-file")`, not the command line, and can arrive before the
   app is ready. Register the listener before `ready` (at module top or in
   `will-finish-launching`), call `preventDefault()`, keep the path as the
   waiting file until the window is ready, then open it the same way
   `second-instance` does. Only `.coinleak` paths (case-insensitive) count.

3. **The menu bar.** On a Mac only, set an application menu built from
   roles: `appMenu` (About, Hide, Quit), `editMenu` (Undo, Cut, Copy, Paste,
   Select All, so Cmd+C and Cmd+V work in every field), `windowMenu`. No
   View menu (it holds Reload and the developer tools). Linux and Windows
   keep what they have now. Closing the window still quits the app on every
   platform: CoinLeak has one window.

4. **The sync browser.** `find-browser` also looks in
   `~/Applications/<Browser>.app` (a per-user install), after
   `/Applications`.

5. **Updates.** The in-app updater stays off on a Mac (it already is). The
   About card, on a Mac release build, says: "Built on this Mac. To update,
   run the install command again." and shows the command (one line, a Copy
   button). Reuse the way `testBuild` replaces the update rows.

6. **`scripts/install-mac.sh`**, run as
   `curl -fsSL https://raw.githubusercontent.com/matanyaw9/CoinLeak/main/scripts/install-mac.sh | bash`,
   or as `bash install-mac.sh` after downloading it. Short and plain: a
   reader should be able to check what it does in two minutes.
   - `set -euo pipefail`. Every step prints one plain line first
     ("Getting the CoinLeak code...", "Building CoinLeak (a few
     minutes)..."). Never `sudo`. Never writes outside the home folder.
   - Checks first, with a clear fix for each: macOS (`uname -s` is
     Darwin); `git` works (else: "Run `xcode-select --install`, then run
     this again"); Node 22.13 or newer and npm (else: "Install Node LTS from
     nodejs.org, then run this again").
   - The code lives in `~/Library/Caches/CoinLeak/source` (it can be
     rebuilt; `COINLEAK_SOURCE_DIR` overrides). First run:
     `git clone --depth 1 --branch main`. Later runs: fetch `main` and
     reset the folder to it (the folder is the script's own; say so in a
     comment). `COINLEAK_REPO` and `COINLEAK_BRANCH` override the defaults
     (GitHub `main`), for CI.
   - `npm ci`, `npm run setup`, `COINLEAK_RELEASE=1 npm run dist:mac`.
   - If CoinLeak is running, ask the user to quit it and stop.
   - Copy the built `CoinLeak.app` to `~/Applications/CoinLeak.app` with
     `ditto`. Replace an existing one only if its bundle id is
     `app.coinleak.desktop`; otherwise stop and say why. Then register it
     with Launch Services (best effort) so Spotlight, Launchpad and the
     .coinleak file type find it.
   - End: "CoinLeak is in your Applications folder. Open it from Spotlight
     or Launchpad. To update, run the same command again."
   - `bash install-mac.sh uninstall`: remove `~/Applications/CoinLeak.app`
     and the source folder; then ask (default No) whether to also delete
     CoinLeak's data folder (check the real path: Electron's `userData` on
     a Mac, `~/Library/Application Support/coinleak`), naming it. It never
     touches `.coinleak` files, which live where the user saved them.

7. **CI** (`ci.yml`): add `macos-latest` to the check matrix. On the Mac
   job only, after `npm run check`: `npm run dist:mac`, `codesign --verify
   --deep --strict` on the app, the same fuse checks the release workflow
   runs on Windows, then run `scripts/install-mac.sh` for real (with
   `COINLEAK_REPO`/`COINLEAK_BRANCH` set to this repo and branch on a
   push), check `~/Applications/CoinLeak.app` exists, start it, check it
   is still running after 15 seconds, quit it, then run `uninstall` with
   "no" to the data question and check the app is gone. Skip the script
   steps on pull requests from forks.

8. **README**: under Install, a short "On a Mac" part: what to install
   first (Node LTS from nodejs.org; git comes with Apple's command line
   tools), the one command, one line on what it does and why it builds on
   your Mac, the same steps written out for people who prefer not to pipe
   a script, update (run it again), uninstall. Keep the README short.

9. **Release notes** `docs/release-notes-0.2.0.md`: "CoinLeak 0.2.0:
   CoinLeak on a Mac". One short section on installing on a Mac; say it is
   built on your Mac, updated by running the command again, and that the
   Windows and Linux apps update as usual.

10. Log fixed codes only (`open_file`), never a path.

## Tests

- `mac.test.ts`: the menu template has the edit roles (copy, paste,
  selectAll, undo, redo) and no reload or toggleDevTools; the open-file
  helper accepts `.coinleak` and `.COINLEAK` and refuses other files.
- find-browser: the `~/Applications` paths come after `/Applications`.
- About card: the Mac text and command replace the update rows.
- `bash -n scripts/install-mac.sh` passes; if `shellcheck` is on the
  machine, it passes too (do not install it).
- The CI Mac job (point 7) is the real test. You cannot push: when the
  local work is done, say so in your report and stop. The lead pushes your
  branch, reads the CI result and sends you any failure to fix.

## Out of scope

A downloadable signed and notarized Mac app, a .dmg, Mac assets in the
release workflow, in-app updates on a Mac, a Mac App Store build. Universal
(both chips in one app) builds.
