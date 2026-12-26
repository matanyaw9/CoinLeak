// Acceptance test of spec 47: after a sync failure, a refused file, an IPC
// handler that throws and a window failure, all with private markers in the
// data and in the error messages, no marker is in the log file or the report.

import { mkdirSync, mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openDatabase, writeBackup } from "@core/db";
import { createCategory, ingest, updateTransactions } from "@core/ledger";
import { saveRule } from "@core/rules";
import { bank, idOf, txn } from "@core/testing/ledger";
import { CHANNELS, type Args, type Channel, type Res } from "@shared/ipc";
import type { Result } from "@shared/errors";
import { createHandlers } from "./handlers";
import { registerIpc } from "./ipc";
import { initLog } from "./log";
import { createDocuments, type Documents } from "./documents";
import { createSyncService } from "./sync-service";

const registered = vi.hoisted(() => new Map<string, unknown>());
vi.mock("electron", () => ({
  app: { getPath: () => "/home/USERNAME-MARKER/Documents" },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: {},
  clipboard: { writeText: () => undefined },
  ipcMain: { handle: (channel: string, listener: unknown) => registered.set(channel, listener) },
}));

const TRUSTED = "app://coinleak/index.html";
type Listener = (event: { senderFrame: { url: string } }, args: unknown) => Promise<Result<unknown>>;

// One marker per kind of user field. None may appear in the log or the report.
const MARKERS = [
  "DESC-MARKER",
  "MEMO-MARKER",
  "NOTE-MARKER",
  "CATEGORY-MARKER",
  "RULE-NAME-MARKER",
  "PATTERN-MARKER",
  "FILENAME-MARKER",
  "ACCOUNT-MARKER-4580",
  "USERNAME-MARKER",
  "BANKTEXT-MARKER",
  "12345.67",
  "1234567",
];

let root: string;
let dataDir: string;
let documents: Documents;

const ask = <C extends Channel>(channel: C, args: Args<C>) =>
  (registered.get(channel) as Listener)({ senderFrame: { url: TRUSTED } }, args) as Promise<Result<Res<C>>>;

beforeAll(async () => {
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  root = realpathSync.native(mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-privacy-")));
  dataDir = join(root, "data");
  mkdirSync(dataDir);
  initLog(dataDir, "0.1.0");

  // A file named with a marker, holding an account, rows, a note, a category and a rule full of markers.
  documents = createDocuments({ dataDir, isSyncing: () => false, onReplaced: () => undefined, onState: () => undefined });
  const fresh = openDatabase(join(root, "fresh.db"));
  const file = join(root, "FILENAME-MARKER.coinleak");
  writeBackup(fresh, file);
  fresh.close();
  documents.open(file);
  const database = documents.getDb();
  ingest(
    database,
    [
      bank(
        [txn({ date: "2026-03-02", amount: -1234567, description: "DESC-MARKER", memo: "MEMO-MARKER" })],
        "ACCOUNT-MARKER-4580",
      ),
    ],
    { now: new Date("2026-03-31T09:00:00Z") },
  );
  updateTransactions(database, [idOf(database, "DESC-MARKER")], { note: "NOTE-MARKER" });
  const made = createCategory(database, { name: "CATEGORY-MARKER", kind: "expense", parentId: null, emoji: null, color: null });
  if (!made.ok) throw new Error("test setup: category");
  saveRule(database, {
    id: null,
    rule: {
      name: "RULE-NAME-MARKER",
      enabled: true,
      join: "all",
      conditions: [{ kind: "text", field: "description", mode: "contains", values: ["PATTERN-MARKER"] }],
      setCategoryId: made.category.id,
      setExcluded: null,
    },
  });

  // The real sync service, with a download that fails with a message full of markers.
  const sync = createSyncService({
    getDb: () => documents.getDb(),
    runSync: async (_provider, options) => {
      options.onProgress?.("waiting_for_login");
      throw new Error("DESC-MARKER 12345.67 ACCOUNT-MARKER-4580 /home/USERNAME-MARKER/x BANKTEXT-MARKER");
    },
    ingest,
    emit: () => undefined,
  });
  const real = createHandlers({
    version: "0.1.0",
    dataDir,
    dev: true,
    sync,
    documents,
    reloadWindow: () => undefined,
    clearWindowStorage: () => Promise.resolve(),
    dialogs: {
      save: () => Promise.resolve(null),
      openFile: () => Promise.resolve(join(root, "USERNAME-MARKER-home", "bad.coinleak")),
    },
  });
  const handlers = {
    ...real,
    // An IPC handler that throws with markers in its message.
    "transactions:list": () => {
      throw new Error("DESC-MARKER MEMO-MARKER 1234567 /home/USERNAME-MARKER/coinleak.db");
    },
  };
  registerIpc(handlers as never, (url) => url === TRUSTED);
  expect(CHANNELS.length).toBeGreaterThan(0);

  // 1. A sync failure.
  const sunk = await ask("sync:start", { provider: "discount" } as never);
  expect(sunk.ok).toBe(false);
  // 2. A refused file: not a CoinLeak file, in a folder with a marker name.
  mkdirSync(join(root, "USERNAME-MARKER-home"));
  writeFileSync(join(root, "USERNAME-MARKER-home", "bad.coinleak"), "DESC-MARKER not a database");
  const refused = await ask("file:open", undefined);
  expect(refused.ok).toBe(false);
  // 3. An IPC handler that throws.
  expect((await ask("transactions:list", {})).ok).toBe(false);
  // Spec 65: a damaged Splitwise export, with markers in its names, texts and amounts.
  const csv = "Date,Description,Category,Cost,Currency,USERNAME-MARKER\n2026-01-01,DESC-MARKER,CATEGORY-MARKER,12345.67,ILS,1234567.00\n";
  expect((await ask("shared:read", { text: csv })).ok).toBe(false);
  // 4. A window failure with a marker as the route, and a good one.
  expect((await ask("diag:windowError", { failure: "render", route: "USERNAME-MARKER" as never })).ok).toBe(false);
  expect((await ask("diag:windowError", { failure: "render", route: "settings" })).ok).toBe(true);
});

afterAll(() => {
  documents.close();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

describe("the log and the report hold nothing private", () => {
  it("logged the four failures by code, stage, channel and route", () => {
    const log = readFileSync(join(dataDir, "coinleak.log"), "utf8");
    expect(log).toMatch(/ sync failed provider=discount stage=waiting_for_login code=DATABASE\n/);
    expect(log).toMatch(/ ipc failed channel=file:open code=BACKUP_NOT_COINLEAK\n/);
    expect(log).toMatch(/ ipc failed channel=transactions:list code=UNKNOWN\n/);
    expect(log).toMatch(/ ipc failed channel=shared:read code=FILE_NOT_SPLITWISE\n/);
    expect(log).toMatch(/ window failed failure=render route=settings\n/);
  });

  it("has no marker in the log file", () => {
    const log = readFileSync(join(dataDir, "coinleak.log"), "utf8");
    for (const marker of MARKERS) expect(log, marker).not.toContain(marker);
  });

  it("has no marker in the report", async () => {
    const result = await ask("diag:report", undefined);
    if (!result.ok) throw new Error("the report failed");
    const text = result.value.text;
    expect(text).toContain("Open file: 1 transactions");
    expect(text).toContain("discount: last good sync");
    expect(text).toContain("sync failed provider=discount");
    for (const marker of MARKERS) expect(text, marker).not.toContain(marker);
  });
});
