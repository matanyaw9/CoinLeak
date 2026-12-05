**CoinLeak 0.1.8: Max syncs, and Direct cards pair up**

### What changed

- **Max syncs again.** When Max sent a payment type the download library
  did not know, the whole Max sync failed. Such a payment now comes in as a
  normal purchase.
- **Direct card charges pair with their purchases.** A bank "דירקט" line
  now pairs with the card purchase of the same amount by the day of the
  purchase, even when the card company reports a later billing day. Your
  next sync fixes rows you already have.
- **Point Direct lines at the right card.** In Finance accounts, set your
  Direct card to **Charged per purchase**: bank "דירקט" lines then look at
  that card first, and show its last 4 digits even when they cannot be
  paired.
- **Troubleshooting reports** say how many unpaired card payments have a
  card purchase of the same amount.

### Update

Click **Update to 0.1.8** in the sidebar (or press `U`), then **Restart
to update**. Then sync once. Your data stays.

On a version before 0.1.3, download `CoinLeak-Setup.exe` below and run it
over the old one. Windows may say "Windows protected your PC": click
"More info", then "Run anyway".

Optional: check the download in PowerShell with
`Get-FileHash .\CoinLeak-Setup.exe` and compare it with
`SHA256SUMS.txt`.
