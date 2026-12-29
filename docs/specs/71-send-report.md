# Spec 71: Send a problem report with one click

Status: planned 2026-12-29.

Today a user with a failed sync must save the troubleshooting report (spec 47)
and send it to the developer by hand, through a chat app. Decided with the
owner (2026-12-29):

- A **Send report** button. Nothing is sent without that click, every time.
  No automatic sending, no "always send" setting.
- Reports go to a **small relay** the project runs (a Cloudflare Worker). The
  relay files each report as an issue in a private GitHub repo. The app holds
  no GitHub token; the token lives only in the Worker's secrets.
- The user does not need any account.

This is the one new exception to "Nothing leaves the machine": the report
text, to one fixed address, only on the user's click.

## 1. What is sent

Exactly the troubleshooting report `buildReport()` makes today (counts,
codes, provider ids, log tail; never names, paths, notes, amounts), plus an
optional note the user types (at most 1000 characters). Nothing else: no
machine id, no file name. The dialog shows the full text that will be sent,
scrollable, before the user presses Send.

JSON body: `{ "report": string, "note": string, "version": string }`. The
report is cut to its last 60 000 characters if longer (log tail first to go).

## 2. Where the button is

- The sync result when a provider failed (the failed line in the Sync panel,
  `components/sync/`): a **Send report** link next to the error.
- The existing troubleshooting dialog (`components/settings/report-dialog.tsx`):
  a **Send report** button beside Copy and Save.

Both open the same small dialog: the report text (read only), a note box
("What were you doing? Optional"), **Send** and **Cancel**. Enter in the note
box does not send; Ctrl+Enter sends. Esc cancels. Keyboard shortcut listed.
After sending: "Report sent. Thank you." with the report number the relay
returns (for example "#12"). On failure: "Could not send. Check the internet
connection, or save the report and send it another way." with a Save button.

## 3. Main side

- New IPC `diag:send` `{ note: string }` -> `{ id: number }`. Main builds the
  report itself (the window never supplies report text), adds the note, posts
  it with Electron `net.fetch` to the relay URL, 20 s timeout.
- The relay URL is one constant in `src/main/report-relay.ts`, read from the
  build env `COINLEAK_REPORT_URL` through electron-vite `define` at build time.
  When empty (local dev, forks), the Send button is shown disabled with
  "Sending is not set up in this build."
- Only that exact URL may be called. Add the relay host to whatever main-side
  allowlist the updater uses, or a test that `diag:send` refuses any other URL.
  Do not touch the window CSP: the renderer never talks to the network.
- Logs: `report sent id=12` or `report send_failed code=...` (a fixed code,
  never the server's text).
- At most one send per 60 s (button disabled meanwhile), to stop double clicks
  and loops.
- Errors are `CodedError` codes (`REPORT_SEND_FAILED`, `REPORT_NOT_SET_UP`).

## 4. The relay (`relay/report-worker/`)

A Cloudflare Worker, plain JavaScript or TypeScript, no dependencies, with a
`README.md` the owner can follow step by step (make a free Cloudflare account,
`npx wrangler deploy`, set secrets). Environment:

- `GITHUB_TOKEN` (secret): a fine-grained token with Issues read and write on
  one repo only.
- `REPORT_REPO`: `owner/name` of the private repo for reports.

Behaviour:

- `POST /report` only; anything else 404.
- Body at most 70 KB, must be JSON of the shape above, `report` must start
  with `CoinLeak troubleshooting report`. Otherwise 400.
- Rate limit: Cloudflare's rate limiting binding, 5 per minute per IP.
- Creates an issue titled `Report <version>: <first failing code or "no
  error">`, body = the note, then the report in a code block, label `report`.
  Returns `{ "id": <issue number> }`.
- Never logs the body. Never returns GitHub's error text; returns 502.

Unit tests for the Worker's request checks run in vitest like the rest (pure
function taking a Request, with GitHub's call injected).

## 5. Docs

- `AGENTS.md` and `REQUIREMENTS.md`: the "Nothing leaves the machine" rule
  gains the one exception: a report, on the user's click, to the project's
  relay. Same in the privacy text the app shows, if there is one
  (search `strings.ts` for "leaves").
- `docs/release.md` (or the release workflow): set `COINLEAK_REPORT_URL` from
  a repository variable for release builds.

## Owns

`src/main/report.ts`, new `src/main/report-relay.ts` (+ tests),
`src/main/handlers.ts` (wiring only), `src/shared/ipc.ts`, `src/shared/errors.ts`
(additive), `src/renderer/src/components/settings/report-dialog.tsx`, a new
`components/common/send-report-dialog.tsx`, the failed line in
`components/sync/`, `strings.ts`, `electron.vite.config.ts` (define only),
`relay/report-worker/**`, the docs above, the release workflow (one env line).

## Tests

- `diag:send` posts the built report plus note to the fixed URL, with a fake
  fetch; refuses when the URL is empty; a second send inside 60 s is refused.
- The report sent never contains the open file's name (reuse spec 47's test data).
- Worker: bad method, too big, wrong shape, missing prefix, rate limited,
  GitHub failing -> 502 without its text, success -> id.
- Screenshot of the dialog (light and dark).
- `npm run check` green.

## Not in this spec

Sending without a click. Crash reports from the window. A reply channel to the user.
