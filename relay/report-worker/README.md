# The report relay

CoinLeak's **Send report** button posts a troubleshooting report here (spec 71).
This small Cloudflare Worker files it as an issue in a private GitHub
repository. The app holds no GitHub token: the token lives only in the
Worker's secrets, and the person sending needs no account.

It takes `POST /report` only, at most 70 KB, at most 5 a minute from one
address. It logs nothing.

## Set it up (once, about ten minutes)

You need Node, as for the app itself. Run the commands from this folder
(`relay/report-worker`).

### 1. A private repository for the reports

On GitHub, make a new repository, for example `coinleak-reports`, set to
**Private**. In its Issues, Labels, add a label named `report`.

### 2. A token that can only file issues there

GitHub, Settings, Developer settings, **Fine-grained tokens**, Generate new
token:

- Repository access: **Only select repositories**, and pick only
  `coinleak-reports`.
- Permissions, Repository permissions, **Issues: Read and write**. Nothing
  else (GitHub adds "Metadata: Read" by itself).
- Choose an expiry, and note the date: when it passes, sending fails until
  you make a new token and repeat step 4.

Copy the token. GitHub shows it only once.

### 3. A free Cloudflare account, and deploy

Make an account at <https://dash.cloudflare.com/sign-up> (no card needed).
In `wrangler.toml`, set `REPORT_REPO` to your repository, as `owner/name`.
Then:

```bash
npx wrangler login    # opens the browser once
npx wrangler deploy
```

The first deploy may ask you to choose your `workers.dev` name. At the end it
prints the Worker's address, like
`https://coinleak-report.YOURNAME.workers.dev`.

### 4. The secret

```bash
npx wrangler secret put GITHUB_TOKEN
```

Paste the token when asked. Never write it into a file in this repository.

### 5. Try it

```bash
curl -i -X POST https://coinleak-report.YOURNAME.workers.dev/report \
  -H "Content-Type: application/json" \
  -d '{"report":"CoinLeak troubleshooting report\ntest\n","note":"A test","version":"0.0.0"}'
```

You should get `200` and `{"id":1}`, and see the issue in the repository.

### 6. Tell the app where to send

In the CoinLeak repository on GitHub: Settings, Secrets and variables,
Actions, **Variables**, New repository variable:

- Name: `COINLEAK_REPORT_URL`
- Value: `https://coinleak-report.YOURNAME.workers.dev/report` (with
  `/report`)

The next release has a working Send report button. For a local build:

```bash
COINLEAK_REPORT_URL=https://coinleak-report.YOURNAME.workers.dev/report npm run build
```

## What it answers

| Answer | Meaning |
|--------|---------|
| 200 `{"id": 12}` | Filed as issue 12 |
| 400 | Too big, or not a CoinLeak report |
| 404 | Not `POST /report` |
| 429 | Too many from this address; wait a minute |
| 502 | GitHub refused: check the token, its expiry and `REPORT_REPO` |

The app shows the same "Could not send" message for every failure.

The address is public and needs no password, so anyone can post to it. The
checks and the rate limit keep that small. If it is ever abused, delete the
Worker (`npx wrangler delete`); the app then only says it could not send.
