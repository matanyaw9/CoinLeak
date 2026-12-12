# Spec 58: Install from the AppImage, and a clear uninstall

Owner, 2026-12-13: running the AppImage should install it, so CoinLeak shows
up in the app launcher. The release app and the dev checkout may both be
installed side by side. There must be a clear, trusted uninstall, "well
made".

Read first: `AGENTS.md`, `docs/specs/53-linux-appimage-updates.md`,
`scripts/desktop-install.ts`, `scripts/desktop-entry.ts` and its test,
`src/main/updates.ts` (how an AppImage run is detected), `electron-builder.yml`,
`src/renderer/src/pages/settings-page.tsx`, README "Uninstall".

## Owns

New `src/main/install.ts` (pure parts) with `install.test.ts`, a small
wiring part in `src/main/index.ts` and `src/main/handlers.ts` (new channels
only), `scripts/desktop-entry.ts` and its test, `scripts/desktop-install.ts`,
a new `scripts/desktop-uninstall.ts` and `package.json` scripts for it,
`electron-builder.yml` (only to ship the icons as an extra resource),
`src/renderer/src/pages/settings-page.tsx` (a new section) and a component
for it, `src/renderer/src/strings.ts` (new keys), additive changes to
`src/shared/types.ts` and `src/shared/ipc.ts`, `README.md` (install and
uninstall), `docs/release-notes-0.1.10.md` (one bullet).

## The standard this follows

- An AppImage installs per user, with no root: the file goes in
  `~/Applications` (the AppImage convention), the launcher entry in
  `$XDG_DATA_HOME/applications` (default `~/.local/share/applications`),
  icons in `$XDG_DATA_HOME/icons/hicolor`, the file type in
  `$XDG_DATA_HOME/mime/packages`.
- Uninstall removes exactly what install wrote, and nothing else. Install
  writes the list of what it wrote to `install.json` in CoinLeak's data
  folder; uninstall reads that list. It never deletes the user's
  `.coinleak` files, which live where the user saved them.
- Windows already has the standard: the NSIS installer and Windows'
  Settings > Apps > Installed apps > CoinLeak > Uninstall.

## Build

1. **First run of an AppImage** (the `APPIMAGE` variable is set and no
   `install.json` names this path): a dialog in the window, once.
   - "Install CoinLeak?" Body: "CoinLeak moves to your Applications folder
     (`~/Applications`) and appears in your app launcher. Double-clicking a
     .coinleak file opens it. Nothing outside your home folder changes."
   - **Install** (default) and **Not now**. Not now is remembered; Settings
     offers it again.
   - Install: move the AppImage to `~/Applications/CoinLeak.AppImage`
     (rename; across disks, copy then delete; an existing file there is
     replaced only if it is a CoinLeak AppImage this install wrote), write
     the entry (`appImageEntry`, with `%f` and the MIME type), the icons
     (shipped in the AppImage as an extra resource from `build/icons` and
     `build/icon.svg`), the MIME package, then run `update-mime-database`,
     `update-desktop-database` and `xdg-mime default coinleak.desktop
     application/x-coinleak` as best effort. Write `install.json`. Then
     relaunch from the new path (`app.relaunch({ execPath })`, then exit),
     so updates replace the right file.
   - Already in `~/Applications` and installed: nothing to ask.
   - Not an AppImage run (dev, Windows, screenshot runs): never asks.
2. **Settings > "Install and uninstall"** section:
   - Linux AppImage, installed: "Installed in ~/Applications, in your app
     launcher." and **Uninstall CoinLeak...**
   - Linux AppImage, not installed: **Install** (as above).
   - Windows: **Uninstall CoinLeak...** opens Windows' own uninstaller (the
     `Uninstall CoinLeak.exe` next to the app), after a confirm dialog, and
     quits CoinLeak.
   - Dev runs: a line that this is the dev checkout, `npm run
     desktop:uninstall` removes its launcher entry.
3. **The uninstall dialog** (Linux AppImage), plain and complete:
   - Title "Uninstall CoinLeak?". It lists exactly what will be removed, as
     paths: the app file, the launcher entry, the icons, the .coinleak file
     type.
   - "Your CoinLeak files stay where you saved them." with the recent files'
     folders listed.
   - A checkbox, off by default: "Also delete CoinLeak's settings and
     working copies" with the data folder's path. Before it deletes, every
     open file is saved (spec 56 flush). Never deletes a `.coinleak` file.
   - **Uninstall** and **Cancel**. After uninstalling: remove the listed
     paths, refresh the caches, say "CoinLeak is uninstalled" and quit.
     The running AppImage file can be deleted while it runs.
   - Keyboard: Tab, Enter, Esc, Space on the checkbox.
4. **Dev and release side by side.** The dev checkout's entry becomes
   `coinleak-dev.desktop` ("CoinLeak (dev)"), the release entry stays
   `coinleak.desktop` ("CoinLeak"). `npm run desktop:install` removes an old
   dev entry written as `coinleak.desktop` (only if its Exec runs npm). New
   `npm run desktop:uninstall` removes the dev entry, and the dev's icons
   and MIME package only when no release install uses them. Drop the
   `--appimage` option of `desktop:install`: the app does that now.
5. Log fixed codes and counts only (`install`, `uninstall`, `install_failed
   code=...`), never a path.

## Tests

- install.ts: the list of paths for a given home and `XDG_DATA_HOME`; the
  install plan (move, replace only our own file); uninstall removes only
  the listed paths and refuses any path outside the home folder or ending
  in `.coinleak`; `install.json` read and write.
- desktop-entry: the dev entry name and file name; the removal of an old dev
  `coinleak.desktop` only when it runs npm.
- Screenshots: the install dialog, the Settings section, the uninstall
  dialog (screenshot runs fake an AppImage run with a shot flag; they never
  write outside their temp folder).

## Out of scope

Choosing where files are saved (spec 57). macOS. A system-wide install.
