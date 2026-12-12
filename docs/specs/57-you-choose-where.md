# Spec 57: You choose where your file lives

Owner, 2026-12-13: the first start after spec 56 wrote every profile into a
new `Documents/CoinLeak` folder and showed a message about it. CoinLeak must
not create folders or save files in places the user did not pick. Ask which
file to open and where to save; the user picks the folder (for example their
own `Documents/Finance`).

Read first: `AGENTS.md`, `docs/specs/56-coinleak-files.md`,
`src/main/profiles.ts`, `src/main/documents.ts`, `src/main/index.ts`
(`moveOldProfiles`), `src/renderer/src/components/files/` (start screen,
`file-host.tsx` and its `MovedDialog`).

## Owns

`src/main/profiles.ts` and its test, `src/main/documents.ts` and its test,
`src/main/index.ts` (only `moveOldProfiles` and its call),
`src/main/handlers.ts` (only the new channel), `src/renderer/src/components/files/*`,
`src/renderer/src/strings.ts` (the `file` section), additive changes to
`src/shared/types.ts` and `src/shared/ipc.ts`, `README.md` (the CoinLeak
files part), `docs/release-notes-0.1.10.md` (the CoinLeak files bullet).

## Build

1. **No automatic move.** Delete the one-time move into a folder. CoinLeak
   never creates a folder in Documents (or anywhere outside its own data
   folder) on its own. The conflict copy next to the user's file (spec 56)
   stays as it is: the user chose that folder.
2. **Data from before, saved where the user says.** At start, if the old
   `profiles.json` (or the pre-profile `coinleak.db`) holds profiles that
   are not saved yet (not the Demo, not listed in `profiles-moved.json`),
   and no file was asked for and no recent file opens, the start screen
   shows a first section, above "Start new" and "Open":
   - Title: "Your data from before". One line: "Save it as a CoinLeak file
     and choose the folder. It stays here, untouched, until you do."
   - One row per profile: its name and how many transactions it holds, and
     a button **Save as a file...**. The button opens the system Save dialog
     (title "Save your data as a CoinLeak file"), starting in Documents with
     the name `<profile name>.coinleak`. The user may pick any folder or
     make one in the dialog. Cancel changes nothing.
   - After saving: write the file the same way the move did
     (`writeDatabase`), record the profile in `profiles-moved.json`, add the
     file to the recent list, open it, and show the usual toast "Saved as
     <name>" with Show in folder. With more profiles left, the start screen
     shows them again when the user goes back to it (File menu), and they
     stay listed in that section until saved.
   - The old list and databases stay as the safety net, as in spec 56.
   - Keyboard: the rows are one roving list (`lib/roving.ts`), Enter saves.
3. **Remove the moved message** (`MovedDialog`, the `moved` notice and its
   strings, including the "Anyone who can open this file..." line). Keep a
   short, calm line only in the Save dialog's title or nowhere; no warning
   dialog.
4. **Start new and Save a copy** keep asking with the Save dialog, as now.
   Check that neither falls back to a made-up folder.
5. A new channel, for example `file:saveOldProfile { id }` returning
   `FileSaved | null`, and the old profiles in `FileState` (id, name,
   count). The window never sends a path (spec 56).

## Tests

- profiles: listing old profiles; saving one writes the file at the chosen
  path, marks it moved, leaves the old database untouched; a failed write
  marks nothing; the Demo is never listed.
- documents/main: the start opens the most recent file when one opens; with
  old profiles and no recent file, nothing is written anywhere.
- A screenshot of the start screen with two old profiles (the screenshot run
  can seed a `profiles.json` in its temp data folder; never a real one).

## Out of scope

The Linux launcher and uninstall (spec 58). Deleting the old profiles.
