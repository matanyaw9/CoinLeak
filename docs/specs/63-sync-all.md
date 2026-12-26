# Spec 63: Sync all

One button that syncs every finance account at the same time, instead of
pressing Sync per bank or card and waiting for each.

## What it does

1. **Sync all** is in the Sync panel and on the Finance accounts page, from
   two providers up. It starts a quick sync of every provider listed there
   that is not already syncing. Each opens its own bank window; the user
   logs in to each one, in any order.
2. **Side by side.** The one-sync-at-a-time rule becomes one sync per
   provider. Single Sync buttons also work while another provider syncs.
3. **Independent.** Each row has its own stage, time and Cancel. One that
   fails, times out or is cancelled leaves the others running. Messages
   about a failed or cancelled sync name the provider.
4. **While several run**, rows are one line each and the shared notes are
   said once, above them. The top bar says how many wait for a login, or
   how many are syncing.
5. **Keyboard:** `Y` opens the Sync panel with Sync all focused, so
   `Y`, `Enter` syncs everything. `Y` alone never opens a bank window.

## What stays true

- Every sync has its own browser over a pipe, its own fresh profile and its
  own provider's allowlist, deleted after, as before. Nothing is shared.
- Saving is one synchronous transaction per provider, so two never mix.
- Opening another file, deleting data, and install or uninstall wait until
  no sync runs. Quitting cancels them all and waits for all to clean up.
- `sync:check` runs once before Sync all starts anything, so a file changed
  on another computer gives one message and opens no bank window.
- The login limit (5 minutes) counts for each window from when it opens.

## Tests

- `src/main/sync/index.test.ts`: same provider refused, another one allowed.
- `src/main/sync-service.test.ts`: two at once save both; cancel stops one;
  a failure leaves the other; cancelAll and whenStopped cover all.
- `src/main/handlers.test.ts`: `sync:check` on the demo and a changed file.
- `src/renderer/src/components/sync/sync-runs.test.ts`: state per provider
  and the button's words.
- `src/renderer/src/lib/shortcuts.test.ts`: `Y`.
