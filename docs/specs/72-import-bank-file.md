# Spec 72: Import a bank's or card's own file (CSV or Excel)

Status: planned 2026-12-29. Feature list F134 and F140.

When a sync does not work (a bank changed its site, the user is abroad, a bank
CoinLeak has no scraper for), the user can still download the bank's own
transactions file from its website and drop it on CoinLeak. Every bank's file
looks different, so the user matches the columns once per layout and CoinLeak
remembers it.

## 1. Files read

- `.csv` (comma, semicolon or tab; UTF-8 with or without BOM, or Windows-1255
  for Hebrew files that are not valid UTF-8). Reuse `src/core/import/csv.ts`.
- `.xlsx`: read with no new dependency. An xlsx file is a zip of XML: read the
  zip's central directory, inflate entries with `node:zlib` `inflateRawSync`,
  read `xl/sharedStrings.xml`, `xl/workbook.xml` and the first sheet. Cells
  as text; dates stored as Excel serial numbers turned into ISO days (1900
  system, keep the 1900 leap-year bug in mind). A small, well-tested
  `src/core/import/xlsx.ts`, about 200 lines, no XML library (the needed XML
  subset is small; handle entities and `xml:space`).
- `.xls` (the old binary Excel) and anything else: a clear message, "Open it in
  Excel or LibreOffice and save it as .xlsx or .csv". No reader.
- At most 10 MB and 50 000 rows.

## 2. Matching the columns (once per layout)

After reading, CoinLeak finds the header row: the first of the top 30 rows with
at least 3 non-empty text cells, followed by rows that have a date-like cell
and a number-like cell. A bank file often has title lines above the header and
a total line at the bottom: skip lines whose date cell does not read as a date.

A mapping screen shows the first 10 data rows as a small table with a picker
above each column: **Date**, **Description**, **Amount**, **Money out**,
**Money in**, **Charged date**, **Skip**. Guess from header words (Hebrew and
English: תאריך, תיאור, סכום, חובה, זכות, Date, Description, Amount, Debit,
Credit and the like) and from the values. Either one Amount column (with a
choice "money out is shown as: negative / positive") or a Money out plus Money
in pair. Date order picker: day/month/year (default) or month/day/year,
guessed when a value makes it certain. Numbers accept `1,234.50`, `-50`,
`50-`, `(50)`, a `₪` or other symbol; money becomes integer agorot at this edge.

The user also picks the **account** the file belongs to:
- an existing account (bank or card) from the list, so later syncs and this
  file meet; or
- a new account: name, bank or card, and which provider (or "Other").

The mapping is saved per layout, keyed by a hash of the header row's cell texts,
together with the chosen account. The next file with the same header row goes
straight to the preview, with "Change columns" to go back.

## 3. Preview, then import

The preview shows: rows to add, rows already here (skipped), rows that could
not be read (with their row numbers, never their text in the log), the date
range, and money out and in totals. **Import** adds them; the result is one
toast with Undo (Ctrl+Z), like other bulk changes.

Rows go into the ledger through the same path as synced rows (`ingest()` in
`src/core/ledger/ingest.ts`) so rules, categories, card-bill matching and
everything else apply exactly as for a sync. Imported rows have source
`file` (or the field `ingest` already has for this; add a value if not, with a
migration if the column is checked). Dedup:

- Against rows already in that account, from a sync or an earlier import: same
  day, same amount and same normalized description is the same row
  (`normalizeDescription`, `SequenceCounter` from `ledger/dedup.ts`, so two
  real identical purchases on one day both stay). If `ingest()` dedups only by
  a bank identifier, add the file path described here; do not change how
  synced rows dedup against each other.
- A file imported twice adds nothing the second time.

## 4. Where

- The Sync panel's dropdown gets **Import a bank file...** beside Splitwise's
  Import CSV (spec 65). Also dropping a `.csv` or `.xlsx` on the window opens
  it (Splitwise files keep going to Splitwise: recognize their header first).
- Keyboard: the whole flow works from the keyboard; pickers are a roving list
  (`lib/roving.ts`); Enter on the preview imports. Listed in shortcuts.

## 5. Privacy and logs

The file is read in main, never sent anywhere. Logs: `import file rows=…
added=… skipped=… unreadable=…` and the layout hash's first 8 characters,
never a cell. Errors as `CodedError` codes (`IMPORT_FILE_TYPE`,
`IMPORT_TOO_BIG`, `IMPORT_NO_HEADER`, `IMPORT_UNREADABLE`).

## Owns

New `src/core/import/xlsx.ts`, `bank-file.ts`, `layouts.ts` (+ tests), their
exports in `src/core/import/index.ts`, `src/core/ledger/ingest.ts` only if the
file dedup path needs it, a migration if a new table (`file_layouts`) is needed,
`src/main/handlers.ts` (wiring), `src/shared/ipc.ts`, `types.ts`, `errors.ts`
(additive), new `src/renderer/src/components/import/**`, the Sync panel
dropdown and drop target, `strings.ts`, `docs/banks/README` or a new
`docs/import-files.md` for users.

## Tests

- xlsx: a tiny xlsx built in the test (zip written by a test helper with
  `deflateRawSync`): shared strings, inline strings, numbers, a date serial,
  an empty cell in the middle of a row, a Hebrew header.
- CSV in Windows-1255, with a title line above the header and a total line below.
- Header guess and column guess for: one signed Amount column; Money out and
  Money in columns; `50-` style negatives.
- Import into an account that already has synced rows: the overlap is skipped,
  the rest added; the same file twice adds nothing; two identical purchases on
  one day both stay.
- A layout saved, then a second file with the same header goes to preview.
- Screenshots of the mapping screen and preview (light, dark), on made-up data.
- `npm run check` green.

## Not in this spec

OFX and QIF. Official per-bank layouts shipped with the app (they need real
sample files' header rows; add later from a user report). Old `.xls`.
