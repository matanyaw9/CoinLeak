# 51 In-app updates, like VS Code (F108)

## Goal

Owner, 2026-12-05: "In VS Code when there is a new release there is an
update button that allows me to decide to update myself. Let's do it like
VS Code." Today an update means finding the Releases page, downloading
the installer and running it.

After this spec, on Windows, the installed app:

1. looks for a new version on GitHub by itself, 10 s after start and then
   every 4 hours, unless the user turned that off in Settings;
2. when one exists, shows an **Update** button (sidebar, above "Keyboard
   shortcuts"): "Update to 0.1.3";
3. on click, downloads it (the button shows the percent), then becomes
   **Restart to update**;
4. on that click, closes, installs the new version over the old one and
   starts again. Data is never touched (it lives in `%APPDATA%`).

Nothing happens without the user's click: no automatic download, no
install on quit. One Sonnet agent.

Read first: `AGENTS.md`, `REQUIREMENTS.md` sections 3 and 7, this spec,
`src/main/index.ts`, `src/main/security.ts` (do not edit), `src/main/log.ts`,
`src/main/handlers.ts`, `src/shared/ipc.ts` (how `sync:progress` is pushed
to the window: copy that pattern), and
`src/renderer/src/components/settings/about-section.tsx`.

**Owns:** new `src/main/updates.ts` and `src/main/updates.test.ts`;
`src/main/index.ts` (wiring only), `src/main/handlers.ts` (new channels),
`src/main/log.ts` (new area), `src/shared/ipc.ts` and `src/shared/types.ts`
(additive), `src/shared/errors.ts` (one new code), the sidebar component,
`about-section.tsx`, `strings.ts`, the keyboard shortcut list, their tests,
`electron-builder.yml` (the `publish` block only), `package.json` and
`package-lock.json` (the one dependency below).

Not yours (the lead does them): `.github/workflows/release.yml`, README,
REQUIREMENTS, RELEASE.md.

## Dependency

`electron-updater` **6.8.12**, exact (published 2026-10-26, past the D15
two-week cooldown; its `builder-util-runtime` 9.7.0 is the same one
`electron-builder` 26.18.0 uses):
`npm install --save-exact electron-updater@6.8.12 --before=2026-11-21`.
Say in your report that you added it. Nothing else new.

## electron-builder.yml

Add, so the build packs `app-update.yml` (the CI build stays
`--publish never`; the workflow uploads the files itself):

```yaml
publish:
  provider: github
  owner: matanyaw9
  repo: CoinLeak
  releaseType: release
```

## Main: `src/main/updates.ts`

- Only when `app.isPackaged && process.platform === "win32"`. Anywhere
  else the state is `unsupported` and nothing loads or connects (dev runs,
  Linux, screenshots).
- `autoUpdater` from `electron-updater` with: `autoDownload = false`,
  `autoInstallOnAppQuit = false`, `allowPrerelease = false`,
  `allowDowngrade = false`, `disableDifferentialDownload = true`,
  `logger = null` (its messages hold URLs and paths: never log them).
- **Network lock for the updater.** It uses its own session,
  `autoUpdater.netSession` (partition `electron-updater`). Before the first
  check, harden that session in this file, without touching
  `security.ts` or `policy.ts`: deny every permission, and a
  `webRequest.onBeforeRequest` that allows only `https:` URLs whose host is
  exactly `github.com`, `objects.githubusercontent.com` or
  `release-assets.githubusercontent.com`; anything else is cancelled and
  logged as `update blocked` (no URL). Export the host check as a pure
  function and test it (subdomain tricks like `github.com.evil.example`,
  `http:`, other hosts: refused).
- **Auto check setting** in `<userData>/updates.json`, `{ "autoCheck": true }`
  by default. A missing or unreadable file means `true`. Written when the
  user flips the switch.
- **State** sent to the window (push event `updates:state`, plus a
  `updates:get` request for the current one):
  `unsupported | idle | checking | upToDate | available {version} |
  downloading {percent} | ready {version} | failed`.
  `version` must match `^\d+\.\d+\.\d+$` or it is dropped (never pass text
  from the network through unchecked).
- **Channels:** `updates:get`, `updates:check` (manual, works even with
  auto check off), `updates:download`, `updates:install`
  (`quitAndInstall(false, true)`: the normal installer window, then start
  the app again), `updates:setAutoCheck {on: boolean}`, `updates:autoCheck`
  (read it). All refuse with `BAD_REQUEST` in the wrong state, and do
  nothing when `unsupported`.
- **Errors:** one new code `UPDATE_FAILED`: "Could not get the update.
  Try again later, or download it from the Releases page." Any error from
  the library becomes state `failed` and this code; never its message.
- **Log** (new area `update`): `checked`, `available` (field `version`),
  `downloaded` (field `version`), `failed`, `blocked`, `installing`.
  Add a `version` field checker (the same regex). Nothing else.
- Never start a second check while one is running. Checks and syncs are
  independent of each other.

## Window

- **Sidebar button**, only in `available`, `downloading` and `ready`:
  "Update to 0.1.3" (an arrow-down-circle icon), "Downloading 42%"
  (disabled look, still focusable), "Restart to update". Accent color, like
  VS Code's blue gear badge: noticeable, not alarming.
- **Settings, About:** the version line; a switch "Check for updates
  automatically" (on by default); a "Check for updates" button that runs
  `updates:check` and shows the result in one line ("CoinLeak is up to
  date", "Version 0.1.3 is ready to download", "Could not check for
  updates"); when `unsupported`, the button keeps today's behavior (opens
  the Releases page). Keep the existing Releases page link as a small
  "All versions" link.
- **Keyboard:** the sidebar button is a normal button in the Tab order.
  Add `U` "Update CoinLeak (when an update is available)" to the shortcut
  list: it presses the sidebar button in any of its three states. Check
  `U` is free first; if not, pick a free key and say which.

## Tests (vitest)

- `updates.test.ts` with a fake updater object (inject it; do not load
  the real library in tests): states move check → available → downloading
  → ready → install; `autoDownload`/`autoInstallOnAppQuit` are false;
  auto check off means no timer check, manual check still works; a
  library error gives `failed` and no message text; a bad version string
  is dropped; `unsupported` does nothing; the host check (see above).
- Settings file: missing, broken JSON, false, true.
- Log: the new fields pass the allowlist, a URL in `version` does not.
- Renderer: the button label for each state (light).

## Acceptance

`npm run check` green. Screenshots (headless shows `unsupported`; add a
`?shot=update-available` and `?shot=update-ready` start-route scene that
fakes the state, like the other `shot` scenes): the sidebar with the
button in both states, and Settings, About. Report to
`.claude/shots/REPORT.md`.
