**CoinLeak 0.1.1: sync with Brave, Vivaldi or Chromium too**

### What changed

- **Sync works without Chrome or Edge.** CoinLeak looks for a browser you
  already have: Chrome, then Microsoft Edge, then Brave, Vivaldi or
  Chromium. Before, a computer with Edge removed could not sync.
- **Clearer message when no browser is found:** it now says to install
  Chrome (free). A browser that is found but will not start has its own
  message, and the troubleshooting report says which browser was used
  (only its name, like "brave", never where it is installed).

Brave has not been tried with a real bank login yet. If your bank page
does not load in Brave, try Chrome or Edge, and please tell us: Settings,
"Report a bug or an idea".

### Update

Download `CoinLeak-Setup.exe` below and run it over the old version. Your
data stays. Windows may again say "Windows protected your PC": click
"More info", then "Run anyway".

Optional: check the download in PowerShell with
`Get-FileHash .\CoinLeak-Setup.exe` and compare it with
`SHA256SUMS.txt`.
