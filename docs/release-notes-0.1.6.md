**CoinLeak 0.1.6: sort by category, and clearer sync failure reports**

### What changed

- **Sort by category.** On Transactions, click the **Category** header to
  sort A to Z (by group, then category), and again for Z to A.
  Uncategorized transactions come last. Every column that sorts now shows
  a small sort icon and highlights when you point at it.
- **Better troubleshooting reports.** When a bank or card download fails,
  the report now says why in one fixed word (for example
  `unknown_transaction_type` or `request_failed`), never the bank's or
  library's own text. This helps us fix Max and other cards faster.
- **Code signing policy** in the README, ahead of free code signing from
  SignPath Foundation.

### Update

Click **Update to 0.1.6** in the sidebar (or press `U`), then **Restart
to update**. Your data stays.

On a version before 0.1.3, download `CoinLeak-Setup.exe` below and run it
over the old one. Windows may say "Windows protected your PC": click
"More info", then "Run anyway".

Optional: check the download in PowerShell with
`Get-FileHash .\CoinLeak-Setup.exe` and compare it with
`SHA256SUMS.txt`.
