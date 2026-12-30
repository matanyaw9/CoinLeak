# Importing a file from your bank or card

For when a sync does not work, or CoinLeak does not sync your bank. You
download a statement from the bank's website yourself and give it to
CoinLeak. The file is read on your computer and is not sent anywhere.

## How

1. On the bank's or card company's website, download your transactions as
   **Excel (.xlsx)** or **CSV**.
2. In CoinLeak press **Sync**, then **Import a bank file...**. You can also
   drag the file onto the window.
3. Say what each column holds: Date, Description, and either Amount or Money
   out and Money in. Charged date is optional. CoinLeak guesses; correct what
   it got wrong.
4. Choose the account the file is of, or make a new one.
5. Look at the preview and press **Import**. **Undo** (Ctrl+Z) takes it back
   while the message shows.

The next file with the same column titles goes straight to the preview.
**Change columns** goes back.

## Good to know

- Rows you already have (same day, amount and description) are left out, so
  importing a file twice adds nothing. A later sync does not add them again
  either.
- Importing into an account that syncs works best when the file writes the
  descriptions as the sync does. If a bank words them differently, the same
  purchase can appear twice. Check the preview: it says how many rows are
  already here.
- Amounts are read as shekels. A row whose amount carries another currency
  sign ($, €, £) is not imported; the preview names its line. Pick the column
  with the shekel amount.
- For a card, use the date of the purchase as **Date** and the day it is
  charged as **Charged date**.

## Files

- `.xlsx` and `.csv` (commas, semicolons or tabs; Hebrew in UTF-8 or
  Windows-1255).
- Old Excel files (`.xls`) are not read. Open the file in Excel or
  LibreOffice and save it as `.xlsx` or `.csv`.
- In an Excel file only the first sheet is read.
- Up to 10 MB and 50,000 rows.
