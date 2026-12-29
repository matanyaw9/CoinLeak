// The troubleshooting report text and the diag channels (specs 47, 71): counts
// and provider ids only, the log tail, copy and save of the kept text, and the
// limit on window failure lines, and Send report through a fake fetch.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase, type Db } from "@core/db";
import { ingest, setInternalByUser, trashTransactions } from "@core/ledger";
import { setSetting } from "@core/settings";
import { bank, card, NOW, newDb, txn } from "@core/testing/ledger";
import type { FileDialogs } from "./backup";
import { initLog } from "./log";
import { buildReport, cutReport, diagHandlers, type DiagDeps, type ReportInput } from "./report";
import type { Relay } from "./report-relay";

vi.mock("electron", () => ({
  app: { getPath: () => "/home/someone/Documents" },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: {},
}));

const SYSTEM = { electron: "45.0.0", chrome: "150.0.1", osName: "linux", osRelease: "7.0.0-test", arch: "x64" };

function input(over: Partial<ReportInput> = {}): ReportInput {
  return {
    version: "0.1.0",
    ...SYSTEM,
    now: new Date("2026-12-03T10:00:00Z"),
    db: undefined,
    open: "file",
    recentCount: 2,
    logLines: [],
    ...over,
  };
}

describe("buildReport", () => {
  it("holds the versions, the system, the schema version and what is open", () => {
    const text = buildReport(input({ db: newDb() }));
    expect(text.split("\n")[0]).toBe("CoinLeak troubleshooting report");
    expect(text).toContain("App version: 0.1.0");
    expect(text).toContain("Electron: 45.0.0");
    expect(text).toContain("Chrome: 150.0.1");
    expect(text).toContain("System: linux 7.0.0-test x64");
    expect(text).toMatch(/Schema version: \d+\n/);
    expect(text).toContain("Open: file; recent files: 2");
  });

  it("counts the open file's rows outside the trash, categories, rules and accounts", () => {
    const db = newDb();
    ingest(db, [bank([txn({ date: "2026-03-02", amount: -5000, description: "a" }), txn({ date: "2026-03-03", amount: -900, description: "b" })])], { now: NOW });
    const trashed = (db.prepare("SELECT id FROM transactions ORDER BY id LIMIT 1").get() as { id: number }).id;
    trashTransactions(db, [trashed]);
    const categories = (db.prepare("SELECT COUNT(*) AS n FROM categories").get() as { n: number }).n;
    expect(buildReport(input({ db }))).toContain(`Open file: 1 transactions, ${categories} categories, 0 rules, 1 accounts`);
  });

  it("names each added bank by provider id with the days since its last good sync, or never", () => {
    const db = newDb();
    ingest(db, [bank([txn({ date: "2026-03-02", amount: -5000, description: "a" })])], { now: new Date("2026-11-30T10:00:00Z") });
    setSetting(db, { key: "addedProviders", value: ["discount", "leumi"] });
    const text = buildReport(input({ db }));
    expect(text).toContain("  discount: last good sync 3 days ago");
    expect(text).toContain("  leumi: last good sync never");
  });

  it("includes a bank that has accounts even if it was never added in the picker", () => {
    const db = newDb();
    ingest(db, [card("4321", [txn({ date: "2026-03-02", amount: -5000, description: "a" })])], { now: new Date("2026-12-03T09:00:00Z") });
    expect(buildReport(input({ db }))).toContain("  visaCal: last good sync 0 days ago");
  });

  it("says so when no bank was added", () => {
    expect(buildReport(input({ db: newDb() }))).toContain("Banks:\n  none added");
    expect(buildReport(input({ db: newDb() }))).toContain(
      "Card bills: 0 matched, 0 card bill? (far 0, taken 0, bill day 0, no purchase 0, no card 0), 0 marked by hand, 0 cards synced",
    );
  });

  it("counts card bills matched, unmatched by reason and marked by hand, with no amounts or text", () => {
    const db = newDb();
    const bought = (date: string, amount: number) => txn({ date, amount, description: "SHOP", processedDate: date });
    ingest(db, [card("4321", [bought("2026-03-10", -1111), bought("2026-03-01", -2222)])], { now: NOW });
    const lines: [string, number, string][] = [
      ["2026-03-10", -1111, "דירקט"], // matched
      ["2026-03-11", -1111, "דיירקט"], // taken
      ["2026-03-12", -2222, "דירקט"], // far
      ["2026-03-10", -3333, "כאל"], // the bill day differs
      ["2026-03-28", -4444, "ויזה"], // no purchase
      ["2026-03-10", -5555, "ישראכרט"], // no card
      ["2026-03-10", -6666, "מקס איט"], // marked by hand
    ];
    ingest(db, [bank(lines.map(([date, amount, description]) => txn({ date, amount, description })))], { now: NOW });
    const marked = (db.prepare("SELECT id FROM transactions WHERE description = 'מקס איט'").get() as { id: number }).id;
    setInternalByUser(db, [marked], true, NOW);

    const line = buildReport(input({ db }))
      .split("\n")
      .find((l) => l.startsWith("Card bills:"));
    expect(line).toBe(
      "Card bills: 1 matched, 5 card bill? (far 1, taken 1, bill day 1, no purchase 1, no card 1), 1 marked by hand, 1 cards synced",
    );
  });

  it("still reports when the database would not open", () => {
    const text = buildReport(input({ db: undefined }));
    expect(text).toContain("Schema version: database not open");
    expect(text).not.toContain("Open file:");
  });

  it("ends with the last 300 log lines", () => {
    const logLines = Array.from({ length: 400 }, (_, i) => `line-${i}`);
    const text = buildReport(input({ logLines }));
    expect(text).toContain("line-399\n");
    expect(text).toContain("line-100\n");
    expect(text).not.toContain("line-99\n");
    expect(text.endsWith("line-399\n")).toBe(true);
  });
});

// ---- the channels ----

let root: string;
let dataDir: string;
let db: Db | undefined;
let clip: string[];
let chosen: string | null;
const RELAY = "https://relay.example.test/report";
const relayFetch = vi.fn<Relay["fetch"]>();
let day: Date;
const dialogs = {
  save: vi.fn<FileDialogs["save"]>(() => Promise.resolve(chosen)),
  openFile: vi.fn(() => Promise.resolve(null)),
} satisfies FileDialogs;

function handlers(over: Partial<DiagDeps> = {}) {
  return diagHandlers({
    version: "0.1.0",
    dataDir,
    getDb: () => {
      if (!db) throw new Error("no database open");
      return db;
    },
    files: () => ({ open: "file", recent: 2 }),
    dialogs,
    now: () => day,
    writeClipboard: (text) => clip.push(text),
    system: () => SYSTEM,
    relay: { url: RELAY, fetch: relayFetch },
    ...over,
  });
}

const code = async (fn: () => unknown): Promise<string | undefined> => {
  try {
    await fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
};

const logLines = (): string[] => readFileSync(join(dataDir, "coinleak.log"), "utf8").trimEnd().split("\n");

beforeEach(() => {
  root = mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-report-"));
  dataDir = join(root, "data");
  mkdirSync(dataDir);
  mkdirSync(join(root, "outside"));
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  initLog(dataDir, "0.1.0");
  db = openDatabase(join(dataDir, "working.db"));
  clip = [];
  chosen = null;
  day = new Date("2026-12-03T10:00:00Z");
  relayFetch.mockReset().mockImplementation(() => Promise.resolve(Response.json({ id: 12 })));
});

afterEach(() => {
  db?.close();
  db = undefined;
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

describe("diag:report, diag:copy and diag:save", () => {
  it("builds the report with the log tail and what is open", async () => {
    const ask = handlers();
    const { text } = await ask["diag:report"](undefined);
    expect(text).toContain("Open: file; recent files: 2");
    expect(text).toContain("Open file: 0 transactions");
  });

  it("builds a report even when the database is not open", async () => {
    db?.close();
    db = undefined;
    const { text } = await handlers()["diag:report"](undefined);
    expect(text).toContain("database not open");
  });

  it("copies exactly the text it built, and refuses before any report was built", async () => {
    const ask = handlers();
    expect(await code(() => ask["diag:copy"](undefined))).toBe("BAD_REQUEST");
    expect(await code(() => ask["diag:save"](undefined))).toBe("BAD_REQUEST");
    const { text } = await ask["diag:report"](undefined);
    expect(await ask["diag:copy"](undefined)).toBeNull();
    expect(clip).toEqual([text]);
  });

  it("saves the kept text under the suggested name and returns the file name only", async () => {
    const ask = handlers();
    const { text } = await ask["diag:report"](undefined);
    chosen = join(root, "outside", "mine.txt");
    expect(await ask["diag:save"](undefined)).toEqual({ fileName: "mine.txt" });
    expect(dialogs.save).toHaveBeenCalledWith("report", "CoinLeak report 2026-12-03.txt");
    expect(readFileSync(chosen, "utf8")).toBe(text);
  });

  it("saves nothing when the user cancels, and never into the data folder", async () => {
    const ask = handlers();
    await ask["diag:report"](undefined);
    chosen = null;
    expect(await ask["diag:save"](undefined)).toBeNull();
    chosen = join(dataDir, "report.txt");
    expect(await code(() => ask["diag:save"](undefined))).toBe("FILE_NOT_SAVED");
    expect(existsSync(chosen)).toBe(false);
  });
});

describe("diag:windowError", () => {
  it("logs the failure and the route name", async () => {
    await handlers()["diag:windowError"]({ failure: "render", route: "rules" });
    expect(logLines()[0]).toMatch(/ window failed failure=render route=rules$/);
  });

  it("refuses a failure or a route that is not on the shared lists", async () => {
    const ask = handlers();
    expect(await code(() => ask["diag:windowError"]({ failure: "render", route: "/rules?q=secret" } as never))).toBe("BAD_REQUEST");
    expect(await code(() => ask["diag:windowError"]({ failure: "exploded", route: "rules" } as never))).toBe("BAD_REQUEST");
    expect(await code(() => ask["diag:windowError"](undefined as never))).toBe("BAD_REQUEST");
    expect(existsSync(join(dataDir, "coinleak.log"))).toBe(false);
  });

  it("logs at most 20 lines a minute, then one dropped line with the count", async () => {
    const ask = handlers();
    for (let i = 0; i < 25; i++) await ask["diag:windowError"]({ failure: "error", route: "home" });
    expect(logLines()).toHaveLength(20);
    day = new Date(day.getTime() + 61_000);
    await ask["diag:windowError"]({ failure: "error", route: "home" });
    const lines = logLines();
    expect(lines).toHaveLength(22);
    expect(lines[20]).toMatch(/ window dropped n=5$/);
    expect(lines[21]).toMatch(/ window failed failure=error route=home$/);
  });

  it("writes a pending dropped line before a report, so the report shows it", async () => {
    const ask = handlers();
    for (let i = 0; i < 22; i++) await ask["diag:windowError"]({ failure: "error", route: "home" });
    const { text } = await ask["diag:report"](undefined);
    expect(text).toMatch(/ window dropped n=2\n$/);
  });
});

describe("diag:send", () => {
  /** What the last post went to and held. */
  const postedTo = (): string => relayFetch.mock.lastCall?.[0] ?? "";
  const posted = (): string => String(relayFetch.mock.lastCall?.[1].body);

  it("posts the report the window showed, the note and the version to the fixed address", async () => {
    const ask = handlers();
    const shown = await ask["diag:report"](undefined);
    expect(shown).toMatchObject({ canSend: true, waitSeconds: 0 });
    day = new Date(day.getTime() + 5000);
    expect(await ask["diag:send"]({ note: "I pressed Sync" })).toEqual({ id: 12 });
    expect(relayFetch).toHaveBeenCalledTimes(1);
    expect(postedTo()).toBe(RELAY);
    expect(JSON.parse(posted())).toEqual({ report: shown.text, note: "I pressed Sync", version: "0.1.0" });
    expect(logLines().at(-1)).toMatch(/ report sent id=12$/);
    expect(logLines().join("\n")).not.toContain("I pressed Sync");
  });

  it("takes only the note from the window: extra report text or an address change nothing", async () => {
    const ask = handlers();
    await ask["diag:report"](undefined);
    await ask["diag:send"]({ note: "", report: "PLANTED", url: "https://evil.test/" } as never);
    expect(postedTo()).toBe(RELAY);
    expect(posted()).not.toContain("PLANTED");
  });

  it("never sends the open file's name, nor any row text or amount", async () => {
    // A database named with a marker, holding a marked row (spec 47's privacy data).
    db?.close();
    db = openDatabase(join(dataDir, "FILENAME-MARKER.db"));
    ingest(db, [bank([txn({ date: "2026-03-02", amount: -1234567, description: "DESC-MARKER", memo: "MEMO-MARKER" })], "ACCOUNT-MARKER-4580")], {
      now: NOW,
    });
    const ask = handlers();
    await ask["diag:report"](undefined);
    await ask["diag:send"]({ note: "" });
    const body = posted();
    expect(body).toContain("Open file: 1 transactions");
    for (const marker of ["FILENAME-MARKER", "DESC-MARKER", "MEMO-MARKER", "ACCOUNT-MARKER", "1234567", dataDir]) {
      expect(body, marker).not.toContain(marker);
    }
  });

  it("sends nothing before a report was built, or with a note that is not a short text", async () => {
    const ask = handlers();
    expect(await code(() => ask["diag:send"]({ note: "" }))).toBe("BAD_REQUEST");
    await ask["diag:report"](undefined);
    expect(await code(() => ask["diag:send"](undefined as never))).toBe("BAD_REQUEST");
    expect(await code(() => ask["diag:send"]({ note: 5 } as never))).toBe("BAD_REQUEST");
    expect(await code(() => ask["diag:send"]({ note: "a".repeat(1001) }))).toBe("BAD_REQUEST");
    expect(relayFetch).not.toHaveBeenCalled();
    expect(await ask["diag:send"]({ note: "a".repeat(1000) })).toEqual({ id: 12 });
  });

  it("says the build cannot send, and sends nothing, without a relay address", async () => {
    const ask = handlers({ relay: { url: "", fetch: relayFetch } });
    expect((await ask["diag:report"](undefined)).canSend).toBe(false);
    expect(await code(() => ask["diag:send"]({ note: "" }))).toBe("REPORT_NOT_SET_UP");
    expect(relayFetch).not.toHaveBeenCalled();
  });

  it("refuses a second send within 60 seconds, then allows it", async () => {
    const ask = handlers();
    await ask["diag:report"](undefined);
    await ask["diag:send"]({ note: "" });
    day = new Date(day.getTime() + 59_000);
    expect((await ask["diag:report"](undefined)).waitSeconds).toBe(1);
    expect(await code(() => ask["diag:send"]({ note: "" }))).toBe("REPORT_TOO_SOON");
    expect(relayFetch).toHaveBeenCalledTimes(1);
    day = new Date(day.getTime() + 1000);
    expect(await ask["diag:send"]({ note: "" })).toEqual({ id: 12 });
  });

  it("refuses a second send while the first is still on its way", async () => {
    relayFetch.mockImplementation(() => new Promise<Response>(() => undefined));
    const ask = handlers();
    await ask["diag:report"](undefined);
    void ask["diag:send"]({ note: "" });
    expect(await code(() => ask["diag:send"]({ note: "" }))).toBe("REPORT_TOO_SOON");
    expect(relayFetch).toHaveBeenCalledTimes(1);
  });

  it("answers a failure with a fixed code, and logs no text from the relay or the network", async () => {
    const ask = handlers();
    await ask["diag:report"](undefined);
    relayFetch.mockImplementation(() => Promise.resolve(new Response("SERVER-TEXT", { status: 502 })));
    expect(await code(() => ask["diag:send"]({ note: "" }))).toBe("REPORT_SEND_FAILED");
    expect(logLines().at(-1)).toMatch(/ report send_failed code=REPORT_SEND_FAILED status=502$/);
    day = new Date(day.getTime() + 60_000);
    relayFetch.mockImplementation(() => Promise.reject(new Error("net::ERR SERVER-TEXT")));
    expect(await code(() => ask["diag:send"]({ note: "" }))).toBe("REPORT_SEND_FAILED");
    expect(logLines().at(-1)).toMatch(/ report send_failed code=REPORT_SEND_FAILED$/);
    expect(logLines().join("\n")).not.toContain("SERVER-TEXT");
  });
});

describe("cutReport", () => {
  const logLines = Array.from({ length: 300 }, (_, i) => `line-${i} ${"x".repeat(300)}`);
  const long = buildReport(input({ logLines }));

  it("keeps a report that fits as it is", () => {
    expect(cutReport("short\n")).toBe("short\n");
  });

  it("keeps the head and the newest whole log lines of a long one", () => {
    const cut = cutReport(long);
    expect(cut.length).toBeLessThanOrEqual(60_000);
    expect(cut.length).toBeGreaterThan(59_000);
    expect(cut.split("\n")[0]).toBe("CoinLeak troubleshooting report");
    expect(cut).toContain("App version: 0.1.0");
    expect(cut).toContain("Log (last 300 lines):\nline-");
    expect(cut.endsWith(`${logLines.at(-1)}\n`)).toBe(true);
    expect(cut).not.toContain("line-0 ");
  });
});
