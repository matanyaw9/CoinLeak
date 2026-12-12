// spec 56: the File menu's entries, in order, with their keys.

import { describe, expect, it } from "vitest";
import { s } from "@/strings";
import { fileMenuEntries } from "./file-menu-entries";

describe("the File menu", () => {
  it("lists the actions in order, with their keys", () => {
    expect(fileMenuEntries(false, false).map((e) => [e.label, e.keys])).toEqual([
      [s.file.startNew, "Ctrl+Shift+N"],
      [s.file.open, "Ctrl+O"],
      [s.file.openRecent, undefined],
      [s.file.saveCopy, "Ctrl+Shift+S"],
      [s.file.exportCsv, undefined],
      [s.file.showInFolder, undefined],
    ]);
    expect(fileMenuEntries(false, false).some((e) => e.disabled)).toBe(false);
  });

  it("offers the data from before only while some is left", () => {
    expect(fileMenuEntries(false, false).map((e) => e.action)).not.toContain("oldData");
    const entries = fileMenuEntries(false, false, true);
    expect(entries.map((e) => e.action).indexOf("oldData")).toBe(3);
    expect(entries[3]?.label).toBe(s.file.old.menu);
  });

  it("uses Cmd on a Mac, and the demo has no folder to show", () => {
    const entries = fileMenuEntries(true, true);
    expect(entries.find((e) => e.action === "open")?.keys).toBe("Cmd+O");
    expect(entries.filter((e) => e.disabled).map((e) => e.action)).toEqual(["showInFolder"]);
  });
});
