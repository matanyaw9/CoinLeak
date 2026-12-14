**CoinLeak 0.2.3: Max's "Anomaly detected" page can be passed**

### Fixed

- **Max: the bot check can be solved.** Max sometimes answers the login
  page with "Anomaly detected ... think that you are a bot" and asks you
  to solve a CAPTCHA. The sync window blocked the CAPTCHA, so the page
  showed only a Submit button. It now loads Google's reCAPTCHA (and
  nothing else of Google), as Isracard already does. Solve it, then log in
  as usual.

### Better troubleshooting

- **A failed sync says which outside services the bank page asked for.**
  The troubleshooting report (Settings) now lists the host names the sync
  window blocked, after a sync that failed: names only, never addresses,
  and nothing from your account.

The Windows and Linux apps update as usual. On a Mac, run the install
command again.
