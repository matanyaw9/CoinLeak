# 53 Linux: an AppImage that updates itself (F110)

## Goal

Owner, 2026-12-05: "make that the check for updates and the auto update
work on Linux. Instead of me running git pull all the time." The owner
uses CachyOS (Arch). Format decided by the lead: **AppImage** (one file
for every distribution, and the only Linux format the updater replaces
without asking for the root password).

After this spec, every release also has `CoinLeak.AppImage`. Started from
that file, CoinLeak shows the same Update button as on Windows (spec 51),
and "Update" then "Restart to update" replaces the AppImage file in place.
One Sonnet agent.

Read first: `AGENTS.md`, this spec, `docs/specs/51-in-app-updates.md`,
`src/main/updates.ts` and its test, `electron-builder.yml`,
`scripts/desktop-install.ts`, `scripts/desktop-entry.ts` and its test,
`src/renderer/src/components/settings/about-section.tsx`.

**Owns:** `src/main/updates.ts` and its test, `src/main/index.ts` (the
`supported` line only), `electron-builder.yml` (a `linux` block only),
`scripts/desktop-install.ts`, `scripts/desktop-entry.ts` and its test,
`about-section.tsx` and its test, `strings.ts` (update texts only).

Not yours (the lead does them): `.github/workflows/release.yml`,
README, RELEASE.md, REQUIREMENTS.

## electron-builder.yml

A `linux` block: target `AppImage`, arch `x64`, `artifactName:
CoinLeak.${ext}` (so the file name never changes), category `Finance`,
the existing icons from `build/`. The top-level `publish` block (spec 51)
already makes the build write `latest-linux.yml`. Nothing else changes
for Windows.

## Main

- The updater is supported when `app.isPackaged` and either
  `process.platform === "win32"`, or `process.platform === "linux"` and
  `process.env.APPIMAGE` is set (the AppImage runtime sets it to the
  file's path). Put this rule in a small pure function in `updates.ts`
  (`updaterSupported(platform, isPackaged, env)`) and test it: Windows
  packaged yes; Linux packaged AppImage yes; Linux packaged without
  APPIMAGE (for example unpacked) no; any dev run no.
- Everything else in `updates.ts` stays: the same network lock (same
  three GitHub hosts), the same states, no download or install without a
  click. `quitAndInstall(false, true)` also works for AppImage (it
  replaces the file and starts it again).
- Do not log `process.env.APPIMAGE` (it is a path).

## Desktop entry

`npm run desktop:install` today writes a desktop entry that runs this
checkout's `npm run dev`. Add an option for the AppImage:
`npm run desktop:install -- --appimage /path/to/CoinLeak.AppImage`
writes the same entry (name, icon, `StartupWMClass`) with `Exec` set to
that file, after checking it exists and is executable. Without the option
it behaves as today. Pure parts in `desktop-entry.ts` with tests (the
`Exec` line quoted correctly for a path with spaces).

## Window

Settings, About on Linux started from the AppImage: the same automatic
check switch and "Check for updates" button as Windows. Started any other
way on Linux (dev), unchanged (`unsupported`, opens the Releases page).
No new texts beyond what that needs.

## Tests (vitest)

`updaterSupported` (the cases above), the desktop entry with an AppImage
path, About still shows the right controls for `unsupported` and for a
supported state.

## Acceptance

`npm run check` green. Then build the AppImage locally once:
`npm run build && npx electron-builder --linux AppImage --publish never`,
and report: the file name, its size, that `release/latest-linux.yml`
names it with `version:` and `url:` lines, and that
`release/linux-unpacked/resources/app-update.yml` exists. Do not run the
AppImage (no display here). Report to `.claude/shots/REPORT.md`.
