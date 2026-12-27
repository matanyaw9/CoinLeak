// Spec 69: "What's new" is due once after an update, never on a new install.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createWhatsNew, isOlder } from "./whats-new";

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-news-"));
  path = join(dir, "whats-new.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const start = (newsVersion: string, ranBefore = true) => createWhatsNew({ path, newsVersion, ranBefore });

describe("What's new", () => {
  it("shows after an update from a version that kept no record, until closed", () => {
    expect(start("0.3.0").due()).toBe(true);
    // Quit without closing it: again next time.
    const news = start("0.3.0");
    expect(news.due()).toBe(true);
    news.seen();
    expect(news.due()).toBe(false);
    expect(start("0.3.0").due()).toBe(false);
  });

  it("does not greet a new install with news, but does its next update", () => {
    expect(start("0.3.0", false).due()).toBe(false);
    expect(start("0.3.0").due()).toBe(false);
    expect(start("0.4.0").due()).toBe(true);
  });

  it("is quiet when an older version is started again", () => {
    start("0.4.0").seen();
    expect(start("0.3.0").due()).toBe(false);
  });

  it("takes a damaged record as none", () => {
    writeFileSync(path, "{nope");
    expect(start("0.3.0").due()).toBe(true);
    writeFileSync(path, '{"seen":"../x"}');
    expect(start("0.3.0").due()).toBe(true);
  });

  it("compares versions by number", () => {
    expect(isOlder("0.9.0", "0.10.0")).toBe(true);
    expect(isOlder("0.10.0", "0.9.9")).toBe(false);
    expect(isOlder("0.3.0", "0.3.0")).toBe(false);
  });
});
