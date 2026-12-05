**CoinLeak 0.1.7: Direct cards, and every card payment names its card**

### What changed

- **Direct cards counted once.** Any bank line that pays a Direct debit
  card ("דירקט", "דיירקט", with or without "מצטבר") is now recognized as a
  card payment, so its purchases are not counted twice. Your next sync
  fixes rows you already have.
- **The card's last 4 digits.** A matched card payment reads, for
  example, "Pays Isracard ··1234". A card payment that nothing matched
  reads "Card bill? Isracard ··1234" when only one of your cards fits it.
- **Troubleshooting reports** now count card payments: how many were
  matched to a card and how many were not.

### Update

Click **Update to 0.1.7** in the sidebar (or press `U`), then **Restart
to update**. Then sync once. Your data stays.

On a version before 0.1.3, download `CoinLeak-Setup.exe` below and run it
over the old one. Windows may say "Windows protected your PC": click
"More info", then "Run anyway".

Optional: check the download in PowerShell with
`Get-FileHash .\CoinLeak-Setup.exe` and compare it with
`SHA256SUMS.txt`.
