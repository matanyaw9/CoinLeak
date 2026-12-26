import { afterEach, describe, expect, it, vi } from "vitest";
import { CodedError } from "@shared/errors";
import { ENABLED_PROVIDERS } from "@shared/providers";
import type { ProviderId, ScrapedAccount, ScrapedTransaction, SyncProgress } from "@shared/types";
import { openDatabase } from "@core/db";
import { ingest, listTransactions, type IngestOptions } from "@core/ledger";
import { setSetting } from "@core/settings";
import type { SyncDownload, SyncOptions } from "./sync";
import { createSyncService, QUIT_WAIT_MS, quitAfterSync, type StoppableSync } from "./sync-service";

const SINCE = "2025-05-09";
const TIMINGS = { loginMs: 4200, downloadMs: 31000 };

function row(description: string, status: ScrapedTransaction["status"] = "completed"): ScrapedTransaction {
  return {
    date: "2026-03-01",
    processedDate: status === "completed" ? "2026-03-10" : null,
    amount: -1500,
    originalAmount: null,
    originalCurrency: null,
    description,
    memo: null,
    status,
    installment: null,
    identifier: null,
  };
}

function accounts(provider: ProviderId, ...rows: ScrapedTransaction[][]): ScrapedAccount[] {
  return rows.map((transactions, i) => ({
    provider,
    accountNumber: provider === "visaCal" ? `432${i}` : `100-20030${i}`,
    balance: null,
    transactions,
  }));
}

const download: SyncDownload = { accounts: accounts("visaCal", [row("קפה")]), since: SINCE, timings: TIMINGS };

function setup(run: (provider: ProviderId, options: SyncOptions) => Promise<SyncDownload>) {
  const db = openDatabase(":memory:");
  const events: SyncProgress[] = [];
  const saved: IngestOptions[] = [];
  const service = createSyncService({
    getDb: () => db,
    runSync: run,
    ingest: (d, a, options) => {
      saved.push(options);
      return ingest(d, a, options);
    },
    emit: (p) => events.push(p),
  });
  return { db, events, saved, service };
}

describe("sync service", () => {
  it("downloads, saves, and reports every stage", async () => {
    const { db, events, service } = setup(async (_p, o) => {
      o.onProgress?.("opening_browser");
      o.onProgress?.("waiting_for_login");
      o.onProgress?.("downloading");
      return download;
    });
    const result = await service.start("visaCal");
    expect(result).toEqual({ provider: "visaCal", accounts: 1, newRows: 1, updatedRows: 0 });
    expect(listTransactions(db)).toHaveLength(1);
    expect(events.map((e) => e.stage)).toEqual(["opening_browser", "waiting_for_login", "downloading", "saving", "done"]);
  });

  it("reports failed and passes the code through", async () => {
    const { db, events, service } = setup(async () => {
      throw new CodedError("LOGIN_TIMEOUT");
    });
    await expect(service.start("discount")).rejects.toMatchObject({ code: "LOGIN_TIMEOUT" });
    expect(events.at(-1)?.stage).toBe("failed");
    expect(listTransactions(db)).toHaveLength(0);
  });

  it("turns any other failure into a coded error without its text", async () => {
    const { service } = setup(async () => {
      throw new Error("secret bank text");
    });
    const err = await service.start("discount").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CodedError);
    expect(String((err as Error).message)).not.toContain("secret");
  });

  // ---- spec 63: different providers side by side ----

  /** A bank that waits: each provider ends when the test lets it, or on cancel. */
  function waitingBanks() {
    const finish = new Map<ProviderId, () => void>();
    const run = (provider: ProviderId, o: SyncOptions) =>
      new Promise<SyncDownload>((resolve, reject) => {
        finish.set(provider, () => resolve({ accounts: accounts(provider, [row("קפה")]), since: SINCE, timings: TIMINGS }));
        o.signal?.addEventListener("abort", () => reject(new CodedError("LOGIN_CANCELLED")));
      });
    return { ...setup(run), finish };
  }

  it("syncs two providers at once and saves both", async () => {
    const { db, events, service, finish } = waitingBanks();
    const cal = service.start("visaCal");
    const discount = service.start("discount");
    expect([...finish.keys()]).toEqual(["visaCal", "discount"]);

    finish.get("discount")?.();
    await expect(discount).resolves.toMatchObject({ provider: "discount", newRows: 1 });
    expect(service.isRunning()).toBe(true);
    finish.get("visaCal")?.();
    await expect(cal).resolves.toMatchObject({ provider: "visaCal", newRows: 1 });
    expect(service.isRunning()).toBe(false);
    expect(listTransactions(db)).toHaveLength(2);
    expect(events.filter((e) => e.stage === "done").map((e) => e.provider)).toEqual(["discount", "visaCal"]);
  });

  it("refuses the same provider twice, and cancel stops only that one", async () => {
    const { service, finish } = waitingBanks();
    const cal = service.start("visaCal");
    const discount = service.start("discount");
    await expect(service.start("visaCal")).rejects.toMatchObject({ code: "SYNC_IN_PROGRESS" });

    service.cancel("visaCal");
    await expect(cal).rejects.toMatchObject({ code: "LOGIN_CANCELLED" });
    expect(service.isRunning()).toBe(true);
    finish.get("discount")?.();
    await expect(discount).resolves.toMatchObject({ newRows: 1 });
  });

  it("one provider failing leaves the other running", async () => {
    let finish = (): void => {};
    const { service } = setup((provider) =>
      provider === "discount"
        ? Promise.reject(new CodedError("LOGIN_TIMEOUT"))
        : new Promise((resolve) => (finish = () => resolve(download))),
    );
    const cal = service.start("visaCal");
    await expect(service.start("discount")).rejects.toMatchObject({ code: "LOGIN_TIMEOUT" });
    finish();
    await expect(cal).resolves.toMatchObject({ newRows: 1 });
  });

  it("cancelAll stops every sync, and whenStopped waits for them all", async () => {
    const { service } = waitingBanks();
    const all = Promise.allSettled([service.start("visaCal"), service.start("discount")]);
    service.cancelAll();
    await service.whenStopped();
    expect(service.isRunning()).toBe(false);
    expect((await all).map((r) => r.status)).toEqual(["rejected", "rejected"]);
  });

  it("passes the download's first day to the ledger as since", async () => {
    const { saved, service } = setup(async () => download);
    await service.start("visaCal");
    expect(saved).toEqual([expect.objectContaining({ provider: "visaCal", since: SINCE })]);
  });

  it("asks for no start date with syncFrom max, as before (spec 23)", async () => {
    let asked: SyncOptions | undefined;
    const { service } = setup(async (_p, o) => {
      asked = o;
      return download;
    });
    await service.start("visaCal");
    expect(asked?.startDate).toBeUndefined();
  });

  it("passes the profile's syncFrom day as the start date (spec 23)", async () => {
    let asked: SyncOptions | undefined;
    const { db, service } = setup(async (_p, o) => {
      asked = o;
      return download;
    });
    setSetting(db, { key: "syncFrom", value: "2026-01-15" });
    await service.start("visaCal");
    expect(asked?.startDate?.toISOString()).toBe("2026-01-15T00:00:00.000Z");
  });

  it.each<[ProviderId, string, ScrapedTransaction[][], boolean]>([
    ["visaCal", "no pending row on any card", [[row("קפה")], [row("מאפייה")]], false],
    ["visaCal", "a pending row on one card", [[row("קפה")], [row("מאפייה", "pending")]], true],
    ["discount", "no pending row", [[row("קפה")]], true],
    ["discount", "no rows at all", [[]], true],
  ])("judgePending for %s with %s is %s", async (provider, _label, rows, judged) => {
    const { saved, service } = setup(async () => ({ accounts: accounts(provider, ...rows), since: SINCE, timings: TIMINGS }));
    await service.start(provider);
    expect(saved[0]?.judgePending).toBe(judged);
  });

  it("a Cal download whose pending rows are missing turns no stored pending row gone", async () => {
    let next: SyncDownload = { accounts: accounts("visaCal", [row("מסעדה", "pending")]), since: SINCE, timings: TIMINGS };
    const { db, service } = setup(async () => next);
    await service.start("visaCal");

    next = { accounts: accounts("visaCal", [row("קפה")]), since: SINCE, timings: TIMINGS };
    await service.start("visaCal");
    expect(listTransactions(db).find((t) => t.description === "מסעדה")?.status).toBe("pending");

    next = { accounts: accounts("visaCal", [row("קפה"), row("חניה", "pending")]), since: SINCE, timings: TIMINGS };
    await service.start("visaCal");
    expect(listTransactions(db).find((t) => t.description === "מסעדה")?.status).toBe("gone");
  });

  it.each(["notABank", "__proto__", "constructor", "oneZero", "union"])(
    "rejects %s: unknown, or unsupported in the registry",
    async (provider) => {
      let ran = false;
      const { service } = setup(async () => {
        ran = true;
        return download;
      });
      await expect(service.start(provider as ProviderId)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(ran).toBe(false);
    },
  );

  it("accepts every enabled provider from the registry", async () => {
    const { service } = setup(async () => ({ accounts: [], since: SINCE, timings: TIMINGS }));
    for (const provider of ENABLED_PROVIDERS) {
      await expect(service.start(provider)).resolves.toMatchObject({ provider, accounts: 0 });
    }
  });

  // ---- spec 32: quick sync ----

  it("the first sync is full, the next ones quick, and full asks again for everything", async () => {
    const asked: SyncOptions[] = [];
    const { events, service } = setup(async (_p, o) => {
      asked.push(o);
      return download;
    });
    await service.start("visaCal");
    expect(asked[0]?.startDate).toBeUndefined();
    expect(events[0]?.scope).toEqual({ mode: "full", months: null, from: null });

    await service.start("visaCal");
    expect(asked[1]?.startDate).toBeInstanceOf(Date);
    expect(events.at(-1)?.scope).toMatchObject({ mode: "quick", months: 2 });

    await service.start("visaCal", "full");
    expect(asked[2]?.startDate).toBeUndefined();
    expect(events.at(-1)?.scope?.mode).toBe("full");
  });

  it("refuses an unknown mode before opening anything", async () => {
    let ran = false;
    const { events, service } = setup(async () => {
      ran = true;
      return download;
    });
    await expect(service.start("visaCal", "fast" as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(ran).toBe(false);
    expect(events).toEqual([]);
    expect(service.isRunning()).toBe(false);
  });

  it("logs one timing line per sync, with fixed words and numbers only", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const { service } = setup(async () => download);
      await service.start("visaCal");
      expect(log).toHaveBeenCalledTimes(1);
      const line = String(log.mock.calls[0]?.[0]);
      expect(line).toMatch(
        / sync timing provider=visaCal mode=full loginMs=4200 downloadMs=31000 saveMs=\d+ accounts=1 rows=1$/,
      );
      expect(line).not.toContain("קפה");
      expect(line).not.toContain("4320");
    } finally {
      log.mockRestore();
    }
  });

  it("after a failed sync, logs the hosts the window blocked, most first, 10 at most (a user report)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const blockedHosts: Record<string, number> = { "www.google.com": 3, "cdn.example.com": 9 };
      for (let i = 0; i < 12; i++) blockedHosts[`h${i}.example.com`] = 1;
      const { service } = setup(async (_p, o) => {
        o.onReport?.({ blockedHosts });
        throw new CodedError("LOGIN_CANCELLED");
      });
      await expect(service.start("max")).rejects.toMatchObject({ code: "LOGIN_CANCELLED" });
      const lines = warn.mock.calls.map((c) => String(c[0]));
      expect(lines).toHaveLength(10);
      expect(lines[0]).toMatch(/ sync blocked_host provider=max host=cdn\.example\.com n=9$/);
      expect(lines[1]).toMatch(/ sync blocked_host provider=max host=www\.google\.com n=3$/);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("logs no blocked hosts after a sync that worked", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const { service } = setup(async (_p, o) => {
        o.onReport?.({ blockedHosts: { "www.google.com": 3 } });
        return download;
      });
      await service.start("visaCal");
      expect(warn).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });
});

// ---- spec 44 C: quitting during a sync ----

/** A sync that runs until the test calls `end`. */
function fakeSync(running = true) {
  let end = (): void => {};
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });
  const sync: StoppableSync = {
    isRunning: () => running,
    cancelAll: vi.fn(),
    whenStopped: () => ended,
  };
  return { sync, end };
}

describe("quitAfterSync", () => {
  afterEach(() => vi.useRealTimers());

  it("lets the quit through when no sync runs", () => {
    const { sync } = fakeSync(false);
    const quit = vi.fn();
    const event = { preventDefault: vi.fn() };
    quitAfterSync(sync, quit)(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(sync.cancelAll).not.toHaveBeenCalled();
    expect(quit).not.toHaveBeenCalled();
  });

  it("holds the quit, cancels the sync, and quits only once it has ended", async () => {
    vi.useFakeTimers();
    const { sync, end } = fakeSync();
    const quit = vi.fn();
    const event = { preventDefault: vi.fn() };
    quitAfterSync(sync, quit)(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(sync.cancelAll).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(QUIT_WAIT_MS - 1);
    expect(quit).not.toHaveBeenCalled();

    end();
    await vi.advanceTimersByTimeAsync(0);
    expect(quit).toHaveBeenCalledOnce();
  });

  it("quits anyway when the sync does not end in time", async () => {
    vi.useFakeTimers();
    const { sync } = fakeSync();
    const quit = vi.fn();
    quitAfterSync(sync, quit)({ preventDefault: vi.fn() });
    await vi.advanceTimersByTimeAsync(QUIT_WAIT_MS);
    expect(quit).toHaveBeenCalledOnce();
  });

  it("lets a second quit through at once", () => {
    vi.useFakeTimers();
    const { sync } = fakeSync();
    const listener = quitAfterSync(sync, vi.fn());
    listener({ preventDefault: vi.fn() });
    const second = { preventDefault: vi.fn() };
    listener(second);
    expect(second.preventDefault).not.toHaveBeenCalled();
    expect(sync.cancelAll).toHaveBeenCalledOnce();
  });
});

describe("whenStopped", () => {
  it("resolves at once when no sync runs", async () => {
    const { service } = setup(async () => download);
    await expect(service.whenStopped()).resolves.toBeUndefined();
  });

  it("resolves only after the cancelled sync has finished cleaning up", async () => {
    let cleanedUp = (): void => {};
    const { service } = setup(
      (_p, o) =>
        new Promise((_, reject) => {
          // Like the sync browser: after the abort it still closes and deletes its profile.
          o.signal?.addEventListener("abort", () => {
            cleanedUp = () => reject(new CodedError("LOGIN_CANCELLED"));
          });
        }),
    );
    const run = service.start("visaCal").catch((e: unknown) => e);
    let stopped = false;
    const waiting = service.whenStopped().then(() => {
      stopped = true;
    });
    service.cancelAll();
    await new Promise((r) => setTimeout(r, 10));
    expect(stopped).toBe(false);

    cleanedUp();
    await waiting;
    expect(service.isRunning()).toBe(false);
    await expect(run).resolves.toMatchObject({ code: "LOGIN_CANCELLED" });
  });
});
