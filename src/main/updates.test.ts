// In-app updates (spec 51): the state steps with a fake updater, the setting
// file, the timer, and the network lock's host check.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateState } from "@shared/types";
import {
  createUpdates,
  isAllowedUpdateUrl,
  lockUpdaterSession,
  readAutoCheck,
  updaterSupported,
  type UpdaterLike,
} from "./updates";

type Listeners = Record<string, (arg?: never) => void>;

/** An updater that does nothing until a test calls its events. */
function fakeUpdater() {
  const listeners: Listeners = {};
  const updater = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    allowPrerelease: true,
    allowDowngrade: true,
    disableDifferentialDownload: false,
    logger: null,
    on: (event: string, listener: (arg?: never) => void) => {
      listeners[event] = listener;
    },
    checkForUpdates: vi.fn(() => Promise.resolve(null)),
    downloadUpdate: vi.fn(() => Promise.resolve([])),
    quitAndInstall: vi.fn(),
  } as unknown as UpdaterLike;
  const fire = (event: string, arg?: unknown) => (listeners[event] as unknown as (a?: unknown) => void)(arg);
  return { updater, fire };
}

let dir: string;
let file: string;
const states: UpdateState[] = [];

function setup(options: { supported?: boolean } = {}) {
  const fake = fakeUpdater();
  const loadUpdater = vi.fn(() => Promise.resolve(fake.updater));
  const service = createUpdates({
    supported: options.supported ?? true,
    loadUpdater,
    settingsPath: file,
    emit: (s) => states.push(s),
  });
  return { ...fake, service, loadUpdater };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "coinleak-updates-"));
  file = join(dir, "updates.json");
  states.length = 0;
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe("spec 53: where updates work", () => {
  it.each([
    ["installed Windows app", "win32", true, {}, true],
    ["Linux AppImage", "linux", true, { APPIMAGE: "/home/u/CoinLeak.AppImage" }, true],
    ["Linux packaged without APPIMAGE", "linux", true, {}, false],
    ["Linux with an empty APPIMAGE", "linux", true, { APPIMAGE: "" }, false],
    ["Linux dev run", "linux", false, { APPIMAGE: "/x" }, false],
    ["Windows dev run", "win32", false, {}, false],
    ["macOS packaged", "darwin", true, { APPIMAGE: "/x" }, false],
  ])("%s", (_name, platform, packaged, env, expected) => {
    expect(updaterSupported(platform, packaged, env, true)).toBe(expected);
  });

  it("never in a test build, which is updated with git", () => {
    expect(updaterSupported("win32", true, {}, false)).toBe(false);
    expect(updaterSupported("linux", true, { APPIMAGE: "/home/u/CoinLeak.AppImage" }, false)).toBe(false);
  });
});

describe("the update steps", () => {
  it("goes check, available, downloading, ready, install, and sets the safe flags", async () => {
    const { service, updater, fire } = setup();
    expect(service.get()).toEqual({ kind: "idle" });

    updater.checkForUpdates = vi.fn(() => {
      fire("update-available", { version: "0.1.3" });
      return Promise.resolve(null);
    });
    await expect(service.check()).resolves.toEqual({ kind: "available", version: "0.1.3" });
    expect(updater.autoDownload).toBe(false);
    expect(updater.autoInstallOnAppQuit).toBe(false);
    expect(updater.allowPrerelease).toBe(false);
    expect(updater.allowDowngrade).toBe(false);
    expect(updater.disableDifferentialDownload).toBe(true);
    expect(updater.logger).toBeNull();

    updater.downloadUpdate = vi.fn(() => {
      fire("download-progress", { percent: 41.7 });
      expect(service.get()).toEqual({ kind: "downloading", percent: 41 });
      fire("update-downloaded", { version: "0.1.3" });
      return Promise.resolve([]);
    });
    await expect(service.download()).resolves.toEqual({ kind: "ready", version: "0.1.3" });

    service.install();
    await vi.waitFor(() => expect(updater.quitAndInstall).toHaveBeenCalledWith(false, true));
    expect(states.map((s) => s.kind)).toEqual(["checking", "available", "downloading", "downloading", "ready"]);
  });

  it("says up to date when nothing newer is found, and does not download by itself", async () => {
    const { service, updater, fire } = setup();
    updater.checkForUpdates = vi.fn(() => {
      fire("update-not-available");
      return Promise.resolve(null);
    });
    await expect(service.check()).resolves.toEqual({ kind: "upToDate" });
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
  });

  it("refuses a step in the wrong state with BAD_REQUEST", async () => {
    const { service } = setup();
    await expect(service.download()).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(() => service.install()).toThrow(expect.objectContaining({ code: "BAD_REQUEST" }));
  });

  it("never starts a second check while one runs, nor a check while downloading", async () => {
    const { service, updater } = setup();
    let finish: () => void = () => undefined;
    updater.checkForUpdates = vi.fn(() => new Promise((resolve) => (finish = () => resolve(null))));
    const first = service.check();
    await vi.waitFor(() => expect(service.get().kind).toBe("checking"));
    await expect(service.check()).rejects.toMatchObject({ code: "BAD_REQUEST" });
    finish();
    await first;
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it("a library error becomes failed and a fixed code, never its text", async () => {
    const { service, updater } = setup();
    updater.checkForUpdates = vi.fn(() => Promise.reject(new Error("https://x.example/secret?token=1 C:\\Users\\someone")));
    await expect(service.check()).resolves.toEqual({ kind: "failed" });
    const logged = [...vi.mocked(console.warn).mock.calls].flat().join(" ");
    expect(logged).toContain("update failed code=UPDATE_FAILED");
    expect(logged).not.toContain("secret");
    expect(JSON.stringify(states)).not.toContain("secret");
  });

  it("a failed download throws UPDATE_FAILED and the state is failed", async () => {
    const { service, updater, fire } = setup();
    updater.checkForUpdates = vi.fn(() => {
      fire("update-available", { version: "0.1.3" });
      return Promise.resolve(null);
    });
    await service.check();
    updater.downloadUpdate = vi.fn(() => Promise.reject(new Error("net::ERR secret")));
    await expect(service.download()).rejects.toMatchObject({ code: "UPDATE_FAILED" });
    expect(service.get()).toEqual({ kind: "failed" });
  });

  it("drops a version that is not three plain numbers", async () => {
    const { service, updater, fire } = setup();
    for (const bad of ["0.1.3-beta", "<b>1.2.3</b>", "https://x.example/1.2.3", "1.2", 5, undefined]) {
      updater.checkForUpdates = vi.fn(() => {
        fire("update-available", { version: bad });
        return Promise.resolve(null);
      });
      await expect(service.check()).resolves.toEqual({ kind: "failed" });
    }
    expect(JSON.stringify(states)).not.toContain("x.example");
  });

  it("does nothing when unsupported: no library, no state change, no error", async () => {
    const { service, loadUpdater } = setup({ supported: false });
    expect(service.get()).toEqual({ kind: "unsupported" });
    await expect(service.check()).resolves.toEqual({ kind: "unsupported" });
    await expect(service.download()).resolves.toEqual({ kind: "unsupported" });
    service.install();
    service.start();
    expect(loadUpdater).not.toHaveBeenCalled();
    expect(states).toEqual([]);
  });
});

describe("the timer", () => {
  it("checks 10 s after start and then every 4 hours", async () => {
    vi.useFakeTimers();
    const { service, updater } = setup();
    service.start();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
    service.stop();
    await vi.advanceTimersByTimeAsync(8 * 60 * 60 * 1000);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it("with automatic checks off the timer checks nothing, but a manual check works", async () => {
    vi.useFakeTimers();
    writeFileSync(file, JSON.stringify({ autoCheck: false }));
    const { service, updater } = setup();
    expect(service.autoCheck()).toBe(false);
    service.start();
    await vi.advanceTimersByTimeAsync(5 * 60 * 60 * 1000);
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    await service.check();
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it("flipping the switch is saved, and takes effect for the next timer check", async () => {
    vi.useFakeTimers();
    const { service, updater } = setup();
    service.start();
    service.setAutoCheck(false);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ autoCheck: false });
    await vi.advanceTimersByTimeAsync(11_000);
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    service.setAutoCheck(true);
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it("the timer does not check while a download or a ready update is waiting", async () => {
    vi.useFakeTimers();
    const { service, updater, fire } = setup();
    updater.checkForUpdates = vi.fn(() => {
      fire("update-available", { version: "0.1.3" });
      return Promise.resolve(null);
    });
    await service.check();
    service.start();
    await vi.advanceTimersByTimeAsync(5 * 60 * 60 * 1000);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });
});

describe("the setting file", () => {
  it.each([
    ["missing", undefined, true],
    ["broken JSON", "{nope", true],
    ["not an object", "5", true],
    ["false", '{"autoCheck":false}', false],
    ["true", '{"autoCheck":true}', true],
    ["something else", '{"autoCheck":"no"}', true],
  ])("%s reads as %s", (_name, text, expected) => {
    if (text !== undefined) writeFileSync(file, text);
    expect(readAutoCheck(file)).toBe(expected);
  });

  it("is on by default and survives a restart", () => {
    const first = setup();
    expect(first.service.autoCheck()).toBe(true);
    first.service.setAutoCheck(false);
    expect(setup().service.autoCheck()).toBe(false);
  });
});

describe("the network lock", () => {
  it.each([
    ["https://github.com/matanyaw9/CoinLeak/releases/download/v0.1.3/latest.yml", true],
    ["https://objects.githubusercontent.com/github-production-release-asset/1", true],
    ["https://release-assets.githubusercontent.com/x", true],
    ["http://github.com/x", false],
    ["https://github.com.evil.example/x", false],
    ["https://evil.example/github.com", false],
    ["https://evil.example/?u=https://github.com", false],
    ["https://github.com@evil.example/", false],
    ["https://user:pw@github.com/", false],
    ["https://github.com:8443/", false],
    ["https://api.github.com/x", false],
    ["https://raw.githubusercontent.com/x", false],
    ["https://notgithub.com/x", false],
    ["https://sub.objects.githubusercontent.com/x", false],
    ["wss://github.com/x", false],
    ["file:///etc/passwd", false],
    ["not a url", false],
    ["", false],
  ])("%s -> %s", (url, allowed) => {
    expect(isAllowedUpdateUrl(url)).toBe(allowed);
  });

  it("denies every permission and cancels other hosts, logging only `update blocked`", () => {
    let onRequest: (d: { url: string }, cb: (r: { cancel: boolean }) => void) => void = () => undefined;
    let permission: (...a: never[]) => unknown = () => undefined;
    let check: () => boolean = () => true;
    const ses = {
      setPermissionRequestHandler: (h: typeof permission) => (permission = h),
      setPermissionCheckHandler: (h: typeof check) => (check = h),
      webRequest: { onBeforeRequest: (h: typeof onRequest) => (onRequest = h) },
    };
    lockUpdaterSession(ses as unknown as Parameters<typeof lockUpdaterSession>[0]);

    const callback = vi.fn();
    (permission as (wc: unknown, p: string, cb: (ok: boolean) => void) => void)(null, "notifications", callback);
    expect(callback).toHaveBeenCalledWith(false);
    expect(check()).toBe(false);

    const answer = vi.fn();
    onRequest({ url: "https://github.com/x" }, answer);
    onRequest({ url: "https://evil.example/path?token=SECRET" }, answer);
    expect(answer.mock.calls).toEqual([[{ cancel: false }], [{ cancel: true }]]);
    const logged = vi.mocked(console.warn).mock.calls.flat().join(" ");
    expect(logged).toMatch(/update blocked$/);
    expect(logged).not.toContain("evil");
    expect(logged).not.toContain("SECRET");
  });
});
