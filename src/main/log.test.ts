// The log: only checked fields get through, the file rotates at 1 MB, a failing
// write never throws, and stack frames are reduced to file name, line, column.

import { existsSync, mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { framesOf, initLog, logEvent, readLogTail } from "./log";

let dir: string;

beforeEach(() => {
  dir = realpathSync.native(mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-log-")));
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  initLog(dir, "0.1.0");
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const lines = () => readFileSync(join(dir, "coinleak.log"), "utf8").trimEnd().split("\n");

describe("logEvent", () => {
  it("writes time, version, area, event and checked fields, and the same line to the console", () => {
    logEvent("sync", "failed", { provider: "discount", stage: "downloading", code: "NETWORK" });
    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z 0\.1\.0 sync failed provider=discount stage=downloading code=NETWORK$/);
    expect(console.error).toHaveBeenCalledWith(lines()[0]);
  });

  it("writes ? for a value that is not in its fixed set, and for a key with no checker", () => {
    logEvent("sync", "failed", {
      provider: "My Secret Bank",
      stage: "somewhere in /home/bob",
      code: new Error("boom"),
      note: "free text",
      "bad key with spaces": 1,
    });
    expect(lines()[0]).toMatch(/ sync failed provider=\? stage=\? code=\? note=\? \?=\?$/);
  });

  it("takes only finite, non-negative numbers, rounded", () => {
    logEvent("sync", "timing", { loginMs: 12.6, downloadMs: -1, saveMs: Number.NaN, rows: Infinity, accounts: "3", n: 0 });
    expect(lines()[0]).toMatch(/ sync timing loginMs=13 downloadMs=\? saveMs=\? rows=\? accounts=\? n=0$/);
  });

  it("takes only our own frames for the frames field", () => {
    logEvent("app", "uncaught", { via: "exception", frames: "index.js:10:5,index.js:20:7" });
    logEvent("app", "uncaught", { via: "exception", frames: "/home/bob/app/index.js:10:5" });
    logEvent("app", "uncaught", { via: "exception", frames: "Error: card 4580 paid" });
    expect(lines()[0]).toMatch(/via=exception frames=index\.js:10:5,index\.js:20:7$/);
    expect(lines()[1]).toMatch(/frames=\?$/);
    expect(lines()[2]).toMatch(/frames=\?$/);
  });

  it("takes a bare host name for the host field, never a URL, path, port or text", () => {
    const hosts = [
      "www.google.com",
      "https://www.google.com/recaptcha/",
      "www.google.com/recaptcha",
      "www.google.com:443",
      "max.co.il?u=1",
      "localhost",
      "card 4580 paid",
      `${"a".repeat(80)}.com`,
    ];
    for (const host of hosts) logEvent("sync", "blocked_host", { provider: "max", host, n: 2 });
    expect(lines()[0]).toMatch(/sync blocked_host provider=max host=www\.google\.com n=2$/);
    for (const line of lines().slice(1)) expect(line).toMatch(/host=\? n=2$/);
  });

  it("knows IPC channels, routes and window failures, and nothing else", () => {
    logEvent("ipc", "failed", { channel: "accounts:list", code: "UNKNOWN" });
    logEvent("ipc", "failed", { channel: "accounts:Coffee Shop", code: "UNKNOWN" });
    logEvent("window", "failed", { failure: "render", route: "settings" });
    logEvent("window", "failed", { failure: "render", route: "/transactions?q=secret" });
    expect(lines().map((l) => l.split(" ").slice(2).join(" "))).toEqual([
      "ipc failed channel=accounts:list code=UNKNOWN",
      "ipc failed channel=? code=UNKNOWN",
      "window failed failure=render route=settings",
      "window failed failure=render route=?",
    ]);
  });

  it("writes to the console only until the log is started, and never throws when the file cannot be written", () => {
    initLog(join(dir, "coinleak.log"), "0.1.0"); // a file where a folder should be
    expect(() => logEvent("db", "open_failed", { code: "DATABASE" })).not.toThrow();
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it("stamps ? when the version is not a plain version", () => {
    initLog(dir, "1.0 /home/bob");
    logEvent("security", "blocked");
    expect(lines()[0]).toMatch(/Z \? security blocked$/);
  });
});

describe("rotation and reading", () => {
  it("moves a log over 1 MB to coinleak.1.log, dropping the older .1", () => {
    writeFileSync(join(dir, "coinleak.1.log"), "ancient\n");
    writeFileSync(join(dir, "coinleak.log"), `${"x".repeat(1024 * 1024)}\nlast-before\n`);
    logEvent("security", "blocked");
    expect(readFileSync(join(dir, "coinleak.1.log"), "utf8")).toContain("last-before");
    expect(readFileSync(join(dir, "coinleak.1.log"), "utf8")).not.toContain("ancient");
    expect(lines()).toHaveLength(1);
  });

  it("keeps one file while it is under 1 MB", () => {
    logEvent("security", "blocked");
    logEvent("security", "blocked");
    expect(lines()).toHaveLength(2);
    expect(existsSync(join(dir, "coinleak.1.log"))).toBe(false);
  });

  it("returns the last n lines across both files, oldest first", () => {
    writeFileSync(join(dir, "coinleak.1.log"), "a\nb\nc\n");
    writeFileSync(join(dir, "coinleak.log"), "d\ne\n");
    expect(readLogTail(4)).toEqual(["b", "c", "d", "e"]);
    expect(readLogTail(100)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("returns nothing when there is no log or the folder is gone", () => {
    expect(readLogTail(10)).toEqual([]);
    initLog(join(dir, "missing", "deeper"), "0.1.0");
    expect(readLogTail(10)).toEqual([]);
  });
});

describe("framesOf", () => {
  it("keeps file name, line and column of frames inside out/main, five at most", () => {
    const e = new Error("card 4580-1234 paid 99.90 at SECRET SHOP");
    e.stack = [
      "Error: card 4580-1234 paid 99.90 at SECRET SHOP",
      ...[1, 2, 3, 4, 5, 6, 7].map((n) => `    at f${n} (/home/bob/CoinLeak/out/main/index.js:${n}0:${n})`),
    ].join("\n");
    expect(framesOf(e)).toBe("index.js:10:1,index.js:20:2,index.js:30:3,index.js:40:4,index.js:50:5");
  });

  it("skips frames outside out/main, and handles Windows paths", () => {
    const e = new Error("x");
    e.stack = [
      "Error: x",
      "    at a (node:internal/process/task_queues:95:5)",
      "    at b (/home/bob/CoinLeak/node_modules/puppeteer/lib/x.js:1:2)",
      "    at c (C:\\Users\\bob\\AppData\\Local\\Programs\\CoinLeak\\resources\\app.asar\\out\\main\\index.js:7:8)",
    ].join("\n");
    expect(framesOf(e)).toBe("index.js:7:8");
  });

  it("gives nothing for a value that is not an error", () => {
    expect(framesOf("card 4580")).toBe("");
    expect(framesOf({ stack: "out/main/index.js:1:1" })).toBe("");
    expect(framesOf(undefined)).toBe("");
  });
});

describe("spec 51: update lines", () => {
  it("lets a plain version through and writes anything else as ?", () => {
    logEvent("update", "available", { version: "0.1.3" });
    logEvent("update", "available", { version: "https://evil.example/0.1.3" });
    logEvent("update", "downloaded", { version: "0.1.3-beta" });
    logEvent("update", "failed", { code: "UPDATE_FAILED" });
    const text = lines().join("\n");
    expect(text).toContain("update available version=0.1.3");
    expect(text).toContain("update available version=?");
    expect(text).toContain("update downloaded version=?");
    expect(text).toContain("update failed code=UPDATE_FAILED");
    expect(text).not.toContain("evil");
  });
});
