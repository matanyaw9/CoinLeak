// spec 51: the words on the sidebar button for each state, and the one line About shows.

import { describe, expect, it } from "vitest";
import { s } from "@/strings";
import { checkResultText, updateLabel } from "./update-button";

describe("updateLabel", () => {
  it("names the step for the three states that show the button", () => {
    expect(updateLabel({ kind: "available", version: "0.1.3" })).toBe("Update to 0.1.3");
    expect(updateLabel({ kind: "downloading", percent: 42 })).toBe("Downloading 42%");
    expect(updateLabel({ kind: "ready", version: "0.1.3" })).toBe("Restart to update");
  });

  it.each(["unsupported", "idle", "checking", "upToDate", "failed"] as const)("shows nothing when %s", (kind) => {
    expect(updateLabel({ kind })).toBeNull();
  });
});

describe("checkResultText", () => {
  it("says the result in one line", () => {
    expect(checkResultText({ kind: "upToDate" })).toBe("CoinLeak is up to date");
    expect(checkResultText({ kind: "available", version: "0.1.3" })).toBe("Version 0.1.3 is ready to download");
    expect(checkResultText({ kind: "failed" })).toBe("Could not check for updates");
    expect(checkResultText({ kind: "checking" })).toBe(s.about.checking);
    expect(checkResultText({ kind: "idle" })).toBeNull();
  });
});
