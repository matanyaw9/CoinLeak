# 56 CoinLeak files: open a `.coinleak` file like a document (F116)

## Goal

CoinLeak opens and edits `.coinleak` files the way a word processor opens
documents. A file in a folder that a sync tool already keeps in step
(Syncthing, Dropbox, OneDrive, Google Drive) is then the same money data
on every computer. Files **replace profiles**: no profile list, no profile
switcher. The request: "Opening CoinLeak will open the most recent opened
file by default. There should be a 'save a copy', 'export transactions as
csv', 'open recent' and 'start new'."

One Sonnet agent. Read first: `AGENTS.md`, `REQUIREMENTS.md` sections 3
and 7, this spec, `src/main/profiles.ts`, `src/main/backup.ts`,
`src/main/saved-file.ts`, `src/core/db/backup.ts` (`writeBackup`,
`checkBackup`), `src/core/db/restore.ts`, `src/core/db/index.ts`,
`src/main/index.ts` (start, single instance, `openCurrentDb`),
`src/main/handlers.ts` (`profiles:*`, `backup:*`), the renderer's
`components/layout/profile-switcher.tsx`, `profiles-section.tsx`,
`use-profiles.ts`, `components/settings/backup-section.tsx`,
`danger-zone.tsx`, the welcome screen, `electron-builder.yml`,
`scripts/desktop-entry.ts`.

**Owns:** a new `src/main/documents.ts` (open, work, save back, recent,
conflicts) with its test, `src/main/profiles.ts` (becomes the one-time
move, then only what the move needs), `backup.ts`, `saved-file.ts`,
`handlers.ts`, `index.ts` (start and the file to open from the command
line or a second instance), `src/shared/types.ts`, `ipc.ts` and
`errors.ts` (profile channels may be removed; say so in the report), the
renderer files above plus a new start screen and File menu, `strings.ts`,
the shortcut list, `electron-builder.yml` (file association),
`scripts/desktop-entry.ts` (MIME type), `README.md` (the Profiles
wording). No new dependencies.

## The model

- **A CoinLeak file is the backup format that exists today:** one whole
  SQLite database, checked with `checkBackup` before it opens. Nothing
  new to read or write.
- **CoinLeak never edits the file in place.** SQLite's side files
  (`-wal`, `-shm`) and a sync tool copying a file mid-write would break
  it. Instead:
  - **Open:** check the file, copy it into the data folder as the
    working copy (`working/<id>.db`, WAL as today), and open that.
  - **Save back:** after changes, write the whole working copy to the
    file with `writeBackup` (temp file next to it, then rename). A sync
    tool only ever sees a whole file.
  - **When:** about 2 seconds after the last change (`SELECT
    total_changes()` on the open connection, checked on a short timer, is
    enough to notice one; any simpler sure way is fine), and always
    before quit, before opening another file, and before Save a copy. A
    sync is saved back once when it ends, not row by row.
  - The title bar and the File chip show the file name. A quiet "Saved"
    state is enough; no Save button is needed, since every change is kept.
- **The file is the truth, the working copy is a cache.** On open, an
  existing working copy for that file is used only if the file has not
  changed since it was last saved back (see below); otherwise it is
  replaced from the file.

## Two computers: changes from elsewhere

Remember, per open file, its size and modified time (and a SHA-256 if
cheap) as last read or written.

- **The file changed on disk and this computer has nothing unsaved:**
  reload it quietly (check on window focus and every 30 seconds while
  open; `fs.watch` is unreliable with sync tools) and say "Updated from
  another computer".
- **The file changed on disk and this computer has unsaved changes:**
  never overwrite it. Show a banner: "This file was changed on another
  computer." Two choices:
  - **Use the other computer's version:** first save this computer's
    version as a copy next to it (`<name> (this computer, dd-mm-yyyy
    HH-mm).coinleak`) so nothing is lost, then open the changed file.
  - **Keep this computer's version:** overwrite the file with it.
- A sync tool's own conflict copy (for example `name (conflicted
  copy).coinleak`) is just another file: it can be opened from Open.
- Sync is per computer: no sync runs on a file that has a pending
  conflict.

## Start and the File menu

- **Start:** CoinLeak opens the most recent file that still exists and
  passes `checkBackup`. If none does (first start, file moved, or not
  synced down yet), the **start screen** shows: Start new, Open..., Try the
  demo, and the recent list (a missing file greyed out, "Not found").
- **Recent:** a device list in the data folder (`recent.json`): up to 10
  full paths, most recent first, with a Remove from list action. Paths
  are never logged.
- **The File menu** replaces the profile switcher at the bottom of the
  sidebar. Its chip shows the file's name. Entries:
  - **Start new...** asks where to save and the name (default folder:
    Documents), then how to start: empty, from another file choosing what
    to keep (today's restore tick boxes, F99), or the demo data (today's
    Add profile choices, F98).
  - **Open...**: a `.coinleak` file.
  - **Open recent** with the list.
  - **Save a copy...**: today's Export profile (`writeBackup` to a new
    place). The open file stays the one in use.
    The message afterwards has Show in folder and Open; Ctrl+O opens the copy
    while the message shows (12 seconds).
  - **Export transactions as CSV...**: today's CSV export.
  - **Show in folder**: the open file in the file manager (`showItemInFolder`, as
    `saved-file.ts` does).
  Keys: Ctrl+O Open, Ctrl+Shift+N Start new, Ctrl+Shift+S Save a copy, and
  the menu reachable by keyboard like the other menus. Add them to the
  shortcut list. Settings' "Backup and export" section points to the
  same actions.
- **Try the demo** opens the demo data as an unsaved file (working copy
  only, no path), with a clear "Demo: made-up numbers" chip as today, and
  "Save a copy..." to keep it.
- **Double-click a `.coinleak` file** opens it: `fileAssociations` in
  `electron-builder.yml` (Windows), the MIME type in the Linux desktop
  entry (`scripts/desktop-entry.ts`), the path from the command line on
  start and from `second-instance` while running (the single instance
  lock stays). A file from the command line is checked like any other.
- **Renaming, moving and deleting** a file happen in the file manager, as
  with any document. The danger zone keeps "Delete all CoinLeak data on
  this computer" (the data folder only; it says that files elsewhere are
  not touched) and drops the profile actions.

## Moving from profiles (one time)

On the first start of this version, for each profile except the Demo:
write it with `writeBackup` to `Documents/CoinLeak/<profile name>.coinleak`
(a free name: `<name> (2)` and so on), add it to Recent in order of last
use, and open the one that was current. Show once: "Your profiles are now
CoinLeak files in Documents/CoinLeak. To use one on another computer,
move it into a folder your sync tool keeps in step." with Show in folder.
Keep the old profile databases untouched in the data folder for this
version (a safety net); a later version deletes them. A failed move of
one profile is reported by name in the message and that profile stays
where it was; the move tries again next start.

## Safety and privacy

- The file is not encrypted (as backups today). Say so once in Start new
  and in the move message: "Anyone who can open this file can read your
  transactions. A synced folder puts it on that service's servers too."
- `checkBackup` runs on every file before it opens, including on reload.
- Logs keep codes and counts only: never a path or a file name.
- Do not weaken the window security. The window never sends a path:
  main shows the dialogs, and Open recent sends an index into the list
  main keeps.

## Not in this spec

Encryption with a password, opening two files in two windows, merging two
versions row by row, a lock file.

## Tests (vitest)

`documents.ts`: open checks and copies; save back writes a whole file
and updates the remembered size and time; a change on disk with nothing
unsaved reloads; with unsaved changes it keeps both (the copy name) or
overwrites, as chosen; recent list order, cap, missing files; the
one-time move (names, failures, runs once). Handlers: Open recent with a
bad index is BAD_REQUEST; no log line holds a path. Light window tests
for the File menu entries.

## Acceptance

`npm run check` green, `npm run dist:win` builds. Screenshots: the start
screen with a recent list, the File menu open, the "changed on another
computer" banner, the one-time move message. Report to
`.claude/shots/REPORT.md` (at most 40 lines), including the list of
removed channels and anything the lead must change outside "Owns".
