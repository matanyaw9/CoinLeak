**CoinLeak 0.1.3: update with one click**

### What changed

- **Updates from inside the app.** When a new version is out, an
  **Update** button appears in the sidebar (or press `U`). Click it, then
  **Restart to update**. Nothing downloads or installs until you click.
  CoinLeak looks for new versions on GitHub a few seconds after it starts
  and every 4 hours; it sends nothing about you or your money, and you can
  turn this off in Settings, About.
- **Card payments counted once.** A bank line that pays a Mastercard,
  written "מסטרקרד" (without the alefs), is now recognized, so the
  purchase is not counted twice. Your next sync fixes rows you already
  have.
- **Savings are not overspending.** When money moved to savings takes
  "What was left" below zero, CoinLeak no longer says you spent more than
  came in: Transactions shows "Moved to savings" next to it, and red is
  kept for months where spending really was higher than income.

### Update

This is the last version you install by hand: download
`CoinLeak-Setup.exe` below and run it over the old version. Your data
stays. From now on, the Update button does it for you.

Windows may say "Windows protected your PC": click "More info", then
"Run anyway". If Smart App Control blocks it, that is because CoinLeak is
not code-signed yet; we are working on it.

Optional: check the download in PowerShell with
`Get-FileHash .\CoinLeak-Setup.exe` and compare it with
`SHA256SUMS.txt`.
