# Spec 70: Bank Hapoalim login is seen, and a stuck login says where it stopped

Status: planned 2026-12-29.

A user report: Bank Hapoalim, logged in fine in the sync window, more than once,
but the sync never started and ended with `LOGIN_TIMEOUT` after 5 minutes. The
log could not say where the window was, so nobody can tell why.

Today self-login counts a login only when the tab's URL equals one of the
library's three success URLs exactly (`self-login.ts` `matches()`):
`/portalserver/HomePage`, `/ng-portals-bt/rb/he/homepage`,
`/ng-portals/rb/he/homepage`. Any query string, hash, trailing slash, other
language segment or new home page path misses.

## 1. See the login by what the library needs, not by one exact URL

For `hapoalim`, a login counts when **all** of these hold:

- the tab's host is `login.bankhapoalim.co.il`;
- the path is not the login flow: it does not start with `/ng-portals/auth`,
  `/AUTHENTICATE`, `/cgi-bin` or `/MCP` (case-insensitive);
- `window.bnhpApp` exists and `window.bnhpApp.restContext` is a non-empty
  string. This is exactly what the library's download waits for first
  (`getRestContext`, hapoalim.js), so it is the real "ready" signal.

Keep the library's own three URLs working (they still count, with the
`bnhpApp` check as `ready`). Build it with the existing `ProviderLogin`
`plan` and `ready` hooks in `src/main/sync/self-login.ts`; no new mechanism.

Also, for every provider, compare string success URLs ignoring the query
string, the hash and one trailing slash on both sides. Regex and function
conditions are unchanged. (Check that no provider's success string has a
query string it depends on; if one does, keep exact matching for it and say so
in the report.)

## 2. Log where a login stopped

When the wait ends with `LOGIN_TIMEOUT` or `LOGIN_CANCELLED` (window closed),
log one line with the tab's last place, made safe:

```
sync login_at provider=hapoalim host=login.bankhapoalim.co.il path=/ng-portals/rb/en/homepage ready=no
```

- `host`: the host only. If the host is not on the provider's allowlist, log
  `host=other` (never a foreign host name).
- `path`: the path only, never the query or hash. Every run of digits becomes
  `#`, every path segment longer than 40 characters becomes `*`, at most 6
  segments (more become `/...`), at most 120 characters.
- `ready`: `yes`, `no` or `none` (no ready check for this provider).
- Also log, at most 10 times per sync, every main-frame navigation during the
  login wait as `sync nav provider=... host=... path=...` with the same rules.
  This shows the path the user took.

Fields must pass `log.ts`'s rules (fixed codes and safe values). Add a test that
a path with an account-like number, a long token segment and a query string is
logged masked.

## 3. Bank note

Update `docs/banks/hapoalim.md`: the new login rule, why (`bnhpApp`), and
that the status stays experimental until a real sync works.

## Owns

`src/main/sync/self-login.ts` (+ test), `src/main/sync/index.ts` only where the
login wait is called and its result logged, `src/main/log.ts` only if a field
rule must allow `path`, `docs/banks/hapoalim.md`.

## Tests

- Unit: `waitForLogin` with a fake page: Hapoalim home page with `?x=1`, with
  `/en/` and with a trailing slash, each counts once `bnhpApp.restContext` is set,
  and not before; `/ng-portals/auth/he/` never counts even with `bnhpApp`.
- Unit: query, hash and trailing slash ignored for string conditions of
  another provider.
- Unit: the masking of `path` and `host=other`.
- `npm run check` green.

## Not in this spec

Sending the report anywhere (spec 71). Importing a bank's file (spec 72).
