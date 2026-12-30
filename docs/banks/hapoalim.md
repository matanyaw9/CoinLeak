# Bank Hapoalim (`hapoalim`)

Status: **experimental**. Self-login is built from the library's own code
and tested against fake pages; no real sync has worked yet, and the status
stays experimental until one does (a user report: logged in, but the sync
never started; spec 70). How CoinLeak syncs Bank Hapoalim with
israeli-bank-scrapers 6.12.2 and self-login.

## Classification

`self-login`. `HapoalimScraper` is browser-based (`lib/scrapers/hapoalim.js`
L180). Its `getLoginOptions()` (L184-192) gives the login page and the
success URLs (L164-170), and its download runs in the logged-in page
(`fetchAccountData`, L129-163). Self-login adds its own way to see that you
logged in (below).

## Login

- Login page: `https://login.bankhapoalim.co.il/cgi-bin/poalwwwc?reqName=getLogonPage` (it redirects to
  `/ng-portals/auth/he/`).
- You type your user code, password and any SMS code into that page yourself. CoinLeak never fills or
  reads the form.
- Logged in means all of these:
  - the tab is on `login.bankhapoalim.co.il`;
  - the path is not the login or password flow: it does not start with
    `/ng-portals/auth`, `/ng-portals-bt/auth`, `/AUTHENTICATE`, `/cgi-bin`,
    `/MCP` or `/ABOUTTOEXPIRE` (any case);
  - `window.bnhpApp.restContext` is a non-empty string. This is what the
    library's download waits for first (`getRestContext`, L68-76), so it is the
    real "ready" signal. Only its presence is read.
- The library's own success URLs (`possibleResults`) still count, with the
  same `bnhpApp` check:
  - `https://login.bankhapoalim.co.il/portalserver/HomePage`
  - `https://login.bankhapoalim.co.il/ng-portals-bt/rb/he/homepage`
  - `https://login.bankhapoalim.co.il/ng-portals/rb/he/homepage`
- Why not those URLs alone: they were compared exactly, so a query string, a
  trailing slash, `/en/` or a new home page path was never seen.
- If the site shows something else after login (messages, a "change your
  password" page), finish it in the window and go to your account's home
  page. The sync waits up to 5 minutes.

## When a login is not seen

The log (`coinleak.log`) says where the window was. `sync nav` lines (at most
10) show the pages it went through, and `sync login_at` the last one, with
`ready=yes|no` for the `bnhpApp` check. Only the host and a masked path are
written: no query, no hash, digits as `#`, long segments as `*`.

## Allowlist

Besides the hosts below, every bank gets the
[CAPTCHA services](README.md#captcha-services-allowed-for-every-bank).

The sync browser may reach only these host suffixes (each covers the name
itself and every subdomain):

| Suffix | Why |
|--------|-----|
| `bankhapoalim.co.il` | Login page (`login.`), its static files (`static2.`), the logged-in site and the `ServerServices` API the download calls from inside the page. |

Checked on 2026-11-08 by loading the login page headless with no credentials and
nothing typed, once freely and once with only this allowlist: with the
allowlist on, the library's own login fields (`#userCode`, `#password`, `.login-btn`) still appeared.
Hosts the page requested: `login.bankhapoalim.co.il`, `static2.bankhapoalim.co.il`.

No third-party host was requested by the login page.

The logged-in site was not visited (that needs a real login). If it needs
another host, the try script lists it under "Blocked hosts" and it can be
added here with a reason.

If the bank tab itself navigates to a host outside the list, the sync stops
with `BLOCKED_REQUEST` instead of leaving you on a browser error page.

## Requests from Node (outside the browser)

None. The download runs inside the logged-in page (`fetchGetWithinPage` and `fetchPostWithinPage` to
`https://login.bankhapoalim.co.il/ServerServices/...`, hapoalim.js L77-150), so every
request goes through the browser and its allowlist.

## History

The library fetches at most one year back plus one day (hapoalim.js
L137-139). Pending rows are the ones with serial number 0 (L59).

## Owner test

1. `npm run sync:try -- hapoalim`
2. Log in yourself in the window that opens, including any SMS code.
3. Expect `Done in ...s.` with plausible counts per account and date range.
   If it fails, send the error code and the "Blocked hosts" lines (no bank
   data is printed).
