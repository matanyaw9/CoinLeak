**CoinLeak 0.1.10: clearer card bills, Show in folder**

### What changed

- **Card bills name their card.** A bank line paying a card you track says
  so where the category goes, for example "Counted on Cal ··7390", and a
  line CoinLeak is unsure about asks "Is this a card bill for Cal ··7390?".
- **Show in folder.** After saving a backup, the CSV or a troubleshooting
  report, "Show in folder" (or a click on the message) opens your file
  manager with the file selected.
- **Home starts with what matters most:** the summary, then Left this
  month, then Budgets, then the charts.
- **"Paid back for a purchase" is gone.** It could crash the window. To
  count money a friend paid you back as less spending, give it the
  purchase's category: it counts as a refund. Rows you linked before keep
  their category.
- **Updated libraries** with security fixes (React Router and others).

### Update

On Windows or Linux: click **Update to 0.1.10** in the sidebar (or press
`U`), then **Restart to update**. Your data stays.

Optional: check a download against `SHA256SUMS.txt` (Windows PowerShell:
`Get-FileHash .\CoinLeak-Setup.exe`; Linux: `sha256sum CoinLeak.AppImage`).
