# Banks and cards

One file per provider, `<provider>.md`: how you log in, what the sync
browser may reach and why, and what to test. The rules themselves are in
`src/main/sync/allowlist.ts`.

The sync browser may reach the provider's own domains (listed in its file)
and the CAPTCHA services below. Everything else is blocked.

## CAPTCHA services allowed for every bank

A bank can add a CAPTCHA to its login page at any time. So that a CAPTCHA
never blocks a login, every bank and card company may load these, and only
these (spec 73):

| Service | Allowed |
|---------|---------|
| Google reCAPTCHA | `www.google.com`, `www.gstatic.com` and `www.recaptcha.net`, only paths under `/recaptcha/` |
| hCaptcha | `hcaptcha.com` and every subdomain, any path (it only serves CAPTCHAs) |
| Cloudflare Turnstile | `challenges.cloudflare.com`, any path |

You solve the CAPTCHA yourself in the bank's window; CoinLeak never solves
or reads it. Everything else from Google and Cloudflare stays blocked: ads,
analytics, tag manager, fonts and public script CDNs.
