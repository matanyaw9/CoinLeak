**CoinLeak 0.1.5: Isracard Direct counted once**

### What changed

- **Isracard Direct counted once.** A bank line "דירקט מצטבר" (an
  Isracard Direct card's charge) is now recognized as paying the card, so
  its purchases are not counted twice. Your next sync fixes rows you
  already have.
- **Card payments say which card.** A bank line matched to a card now
  reads, for example, "Pays Isracard ··1234" instead of just "Card bill".
  Show them with **Show card bills** on Transactions.
- **The version** shows at the bottom left of every screen.
- **Dropdowns in dark mode** are readable: built-in lists (like "Inside"
  when you make a new category) follow the light or dark theme.

### Update

Already on 0.1.3 or newer? Click **Update to 0.1.5** in the sidebar (or
press `U`), then **Restart to update**. Your data stays.

On an older version, download `CoinLeak-Setup.exe` below and run it over
the old one. Windows may say "Windows protected your PC": click "More
info", then "Run anyway".

Optional: check the download in PowerShell with
`Get-FileHash .\CoinLeak-Setup.exe` and compare it with
`SHA256SUMS.txt`.
