# Spec 73: A CAPTCHA never blocks a login, for any bank

Status: planned 2026-12-30.

Today the sync browser's allowlist (`src/main/sync/allowlist.ts`) lets a
CAPTCHA load only for the providers where one was seen (reCAPTCHA for
Isracard, Amex, Behatsdaa, Max; hCaptcha for Max). When another bank adds a
CAPTCHA, its login breaks until a user report and a release. The owner wants
CAPTCHAs never to be the reason a login fails, for any bank, now or later.

## 1. One CAPTCHA list for every provider

Every enabled provider (and any provider added later, with no extra line) may
load these, and only these, CAPTCHA services:

| Service | Allowed |
|---|---|
| Google reCAPTCHA | `www.google.com` and `www.gstatic.com`, path prefix `/recaptcha/` only (as today); `www.recaptcha.net` path prefix `/recaptcha/` |
| hCaptcha | `hcaptcha.com` and its subdomains, any path (a CAPTCHA-only service) |
| Cloudflare Turnstile | `challenges.cloudflare.com`, any path |

Everything else from Google or Cloudflare stays blocked (ads, analytics, tag
manager, fonts). Keep every existing negative test (path tricks, case, `..`,
`%2e`, look-alike hosts, http) and run it for **every** provider.

Replace the per-provider `THIRD_PARTY` and `CAPTCHA_SERVICES` tables with one
shared list applied to all; keep `BLOCKED_PATHS` per provider as it is. The
host resolver rules must let exactly these hosts resolve (no `*.google.com`,
no `*.cloudflare.com`).

## 2. Docs

- `docs/banks/README` (or wherever the allowlist rules are described) and each
  `docs/banks/<provider>.md` that mentions reCAPTCHA or hCaptcha: one shared
  paragraph, "CAPTCHA services allowed for every bank", with the table above
  and why (the user solves it themselves in the bank's window; CoinLeak never
  solves or reads a CAPTCHA).
- `REQUIREMENTS.md` section on the sync browser, if it lists exceptions.

## Owns

`src/main/sync/allowlist.ts` and its test, `src/main/sync/browser.ts` only if
the resolver rules are built there, `docs/banks/**`, the REQUIREMENTS line.

## Tests

- Each service URL allowed for every provider in `ENABLED_PROVIDERS`.
- The current negative list refused for every provider, plus
  `https://www.cloudflare.com/`, `https://cdnjs.cloudflare.com/x.js`,
  `https://www.google.com/recaptcha/../pagead/x` and
  `https://hcaptcha.com.evil.com/`.
- Resolver rules contain the exact hosts and no wildcard for google or cloudflare.
- `npm run check` green.

## Not in this spec

Solving CAPTCHAs automatically (never). Teaching CoinLeak a new bank (F133).
