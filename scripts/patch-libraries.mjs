// Small, reviewed fixes to installed libraries, applied by `npm run setup`
// (after `npm ci`, locally and in CI). Each one must match exactly once, or
// setup fails: a library upgrade then has to look at it again (D15).

import { readFileSync, writeFileSync } from "node:fs";

const PATCHES = [
  {
    // israeli-bank-scrapers 6.12.2, max.js getTransactionType: a payment plan
    // name the library has no case for throws and stops the whole Max
    // download (owner's friend, 2026-12-05: reason=unknown_transaction_type).
    // Count it as a normal purchase instead, like its own planTypeId 5.
    file: "node_modules/israeli-bank-scrapers/lib/scrapers/max.js",
    from: "          throw new Error(`Unknown transaction type ${cleanedUpTxnTypeStr}`);",
    to: "          return _transactions2.TransactionTypes.Normal; // CoinLeak patch: unknown plan names are normal purchases",
  },
];

for (const { file, from, to } of PATCHES) {
  const text = readFileSync(file, "utf8");
  if (text.includes(to)) continue; // applied already
  const count = text.split(from).length - 1;
  if (count !== 1) {
    console.error(`patch-libraries: expected 1 match in ${file}, found ${count}. Recheck this patch.`);
    process.exit(1);
  }
  writeFileSync(file, text.replace(from, to));
  console.log(`patch-libraries: patched ${file}`);
}
