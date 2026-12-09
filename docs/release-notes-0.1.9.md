**CoinLeak 0.1.9: Linux, clear dates, and quicker cash**

### What changed

- **CoinLeak for Linux.** Each release now also has `CoinLeak.AppImage`,
  one file that runs on any 64-bit Linux, with the same **Update** button
  as Windows.
- **Dates as dd-mm-yyyy.** Typed dates always read like `05-12-2026`,
  whatever language your computer uses. The date box also takes
  `5/12/2026` or `5.12.2026`, moves a day with ↑ and ↓, and has a calendar
  button.
- **A "+" on every day** in Transactions adds cash on that day. `N` adds
  cash on the selected transaction's day.
- **Spending, Income or Neither, in color.** The cash form now has
  Neither, for money moved between your own pockets (it needs a "Between
  my pockets" category). Spending is red, Income green, Neither yellow, so
  the choice cannot be missed.
- **Show it.** After adding cash, "Show it" (or a click on the message)
  takes you to that transaction, in its month, highlighted.
- **"Left so far" is income minus spending.** Money moved to savings shows
  next to it and is no longer taken off.
- **Between my pockets amounts** show no plus sign and a softer yellow:
  they are not counted.
- **Paid with.** Mark any transaction as paid with Cash, Bit, PayBox, Card,
  Bank transfer, Standing order or Other: from its menu, or many at once
  from the selection bar (or press `P`). Bank lines that name Bit or PayBox
  get it on their own, and your own choice always wins. Filter by it too.
  Totals do not change: it is a label.
- **Smoother Home charts.** Moving the mouse over Month by month and
  Spending through the month no longer lags.
- **Card payments naming no card** ("חיוב זמני למפתח מזומן") show which
  card when only one card has a charge of the same amount a few days
  around it.

### Update

On Windows (0.1.3 or newer): click **Update to 0.1.9** in the sidebar (or
press `U`), then **Restart to update**. Your data stays.

On Linux: download `CoinLeak.AppImage` below, make it runnable
(`chmod +x CoinLeak.AppImage`) and start it. If it mentions FUSE, install
your system's `fuse2` package (Arch: `sudo pacman -S fuse2`; Ubuntu and
Debian: `sudo apt install libfuse2`).

Optional: check a download against `SHA256SUMS.txt` (Windows PowerShell:
`Get-FileHash .\CoinLeak-Setup.exe`; Linux: `sha256sum CoinLeak.AppImage`).
