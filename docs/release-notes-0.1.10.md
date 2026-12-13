**CoinLeak 0.1.10: CoinLeak files you open like documents**

### What changed

- **CoinLeak files instead of profiles.** CoinLeak now opens and edits a
  `.coinleak` file, like a document. Put it in a folder your sync tool
  keeps in step (Syncthing, Dropbox, OneDrive, Google Drive) and the same
  file opens on every computer. CoinLeak saves on its own a moment after
  each change, and never overwrites a file another computer changed: you
  choose which version to keep, and the other is kept as a copy.
  - **You choose where your files live.** Your profiles are listed on the
    start screen as **Your data from before**: click **Save as a file...**
    and pick the folder, for example a synced one. CoinLeak creates no
    folders of its own, and the old data stays as it is.
  - **The File menu** (bottom left): Start new, Open, Open recent, Save a
    copy, Export transactions as CSV, Show in folder. A double-click on a
    `.coinleak` file opens it.
  - A new file is called `My_Expenses.coinleak` unless you name it, and
    `.coinleak` files show the CoinLeak logo in your file manager.
  - The file is not encrypted: in a cloud folder, that service can read it
    too.
- **Card bills name their card.** A bank line paying a card you track says
  so where the category goes, for example "Counted on Cal ··7390", and a
  line CoinLeak is unsure about asks "Is this a card bill for Cal ··7390?".
- **Show in folder.** After saving a backup, the CSV or a troubleshooting
  report, "Show in folder" (or a click on the message) opens your file
  manager with the file selected.
- **Home starts with what matters most:** the summary, then Left this
  month, then Budgets, then the charts.
- **Left this month no longer takes off money moved to savings,** so it
  matches the summary above it. Savings moves are still shown on the line
  under it.
- **Linux: CoinLeak installs itself, and uninstalls cleanly.** Running the
  AppImage offers to move it to `~/Applications` and add it to your app
  launcher. Settings, **Install and uninstall** removes exactly what was
  added (on Windows it opens Windows' uninstaller). Your `.coinleak` files
  stay.
- **"Paid back for a purchase" is gone.** It could crash the window. To
  count money a friend paid you back as less spending, give it the
  purchase's category: it counts as a refund. Rows you linked before keep
  their category.
- **Count a dropped charge anyway.** When the bank stops reporting a pending
  charge you really paid, right-click it and choose **Count it anyway**. It
  counts like any purchase and stays marked as dropped by the bank.
- **Updated libraries** with security fixes (React Router, the build tools
  and others).

### Update

On Windows or Linux: click **Update to 0.1.10** in the sidebar (or press
`U`), then **Restart to update**. Your data stays. After the restart,
CoinLeak lists it under **Your data from before**: click **Save as a
file...** and pick a folder. Until then it stays where it was, untouched.

Optional: check a download against `SHA256SUMS.txt` (Windows PowerShell:
`Get-FileHash .\CoinLeak-Setup.exe`; Linux: `sha256sum CoinLeak.AppImage`).
