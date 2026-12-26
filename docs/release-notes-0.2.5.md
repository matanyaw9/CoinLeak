**CoinLeak 0.2.5: Sync all your banks and cards at once**

### New

- **Sync all.** One button opens a bank window for every bank and card at
  the same time. Log in to them in any order; each one has its own progress
  and Cancel, and one that fails leaves the others running. It is in the
  Sync panel and on Finance accounts. Keyboard: `Y`, then `Enter`.
- **Filters on the column headers.** On Transactions, each column has its
  own filter, and the header stays in view as you scroll. You can now also
  filter by days and by amount, from and to.

### Better card bills

- **More bank lines pair with the card purchases they pay**, so fewer
  purchases count twice. Lines up to 7 days apart can pair, and so can one
  bill that covers several cards of the same company.
- **When CoinLeak is not sure, it says why and asks which card.**
- The first time you open a file in this version, its card bills are
  matched again. **Your totals for past months can change**, because
  purchases that were counted twice no longer are.

### Fixed

- **A bank page that answers with an error stays open.** Max sometimes
  shows a bot check first, and the window closed before you could solve it.
- **Cards with nothing to download say so.** A card you have not used lately
  kept an old "synced" date after a good sync. It now says "nothing sent for
  it", and a sync that brings nothing no longer claims to be up to date.

The Windows and Linux apps update as usual. On a Mac, run the install
command again.
