# 69: What's new after an update

After an update, a small window in the middle of the screen says what is new.

## What the user gets

- The first start of a version with news shows it once, over whatever screen is up.
  **Let's go**, Enter, Esc or the X closes it, and it does not come back.
- A new install does not see it: nothing is new to them.
- **What's new** in Settings, About opens it again. **All versions** opens the Releases
  page in the browser, as in About.
- The picture on top moves once; with reduced motion it stands still.

## How

- `src/main/whats-new.ts` keeps the version last shown in `<userData>/whats-new.json`.
  Versions before 0.3.0 kept none, so a data folder that is there before this run
  writes anything counts as an update.
- `NEWS_VERSION` (`src/shared/types.ts`) is the version the news is about. It is shown
  when the version last shown is older.
- The words ship with the app (`s.whatsNew`). Nothing is asked of GitHub.
- The question to install an AppImage (spec 58) goes first.
- Screenshot runs never show it, except with `?shot=whats-new`.

## For a new version

With something to tell: change `NEWS_VERSION`, `s.whatsNew` and the picture. With only
small fixes: change nothing, and nobody is interrupted.

## Tests

`src/main/whats-new.test.ts`: after an update from a version without a record, not on a new
install, once only, the next update, an older version, a damaged record.
