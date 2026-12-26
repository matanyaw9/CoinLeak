# Spec 64: Honest sync results

Two user reports from the first Sync all: a bank window closed before it was
seen, and a card kept an old "synced" date right after a good sync.

## A login page that answers with an error

1. When the login page answers with an HTTP error, the window stays open and
   waits for the login as usual. It is often a bot check the user can solve.
   Cancel, closing the window or the 5-minute limit end it.
2. The log gets `sync login_page_error provider=max status=403`: the number
   only, never the address or the page's text.
3. No automatic retry: quick repeated requests can make a bot check stricter.
4. No page at all (no network, a blocked host) still ends the sync at once.

## An account the bank left out

Some banks list only accounts with a transaction in the days asked for.

1. A provider's "Synced" is its last good sync, whatever it brought
   (`SyncRange.lastSyncedAt`, from `sync_runs`).
2. An account that was not in that sync says "synced today 14:50, nothing
   sent for it".
3. A sync that brought no account says "Max sent nothing for your accounts",
   not "up to date": an empty answer can also hide a problem at the bank.
4. `accounts.last_synced_at` keeps meaning "was in a download". Quick sync
   counts back from it, so an unused card is still asked for from the last
   time it was seen.

## Tests

`self-login.test.ts`, `sync-range.test.ts`, `sync-time.test.ts`.
