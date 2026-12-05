import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("library patches (scripts/patch-libraries.mjs, run by npm run setup)", () => {
  it("Max: an unknown payment plan no longer stops the download", () => {
    const max = readFileSync("node_modules/israeli-bank-scrapers/lib/scrapers/max.js", "utf8");
    expect(max).toContain("CoinLeak patch: unknown plan names are normal purchases");
    expect(max).not.toContain("throw new Error(`Unknown transaction type");
  });
});
