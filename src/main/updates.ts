// In-app updates (spec 51, F108): looks for a new version on GitHub, and
// downloads and installs it only when the user clicks. The installed Windows
// app and the Linux AppImage only (spec 53). Never logs or forwards text from
// the network or the library.

import { readFileSync, writeFileSync } from "node:fs";
import type { Session } from "electron";
import type { AppUpdater } from "electron-updater";
import { CodedError } from "@shared/errors";
import { UPDATE_VERSION, type UpdateState } from "@shared/types";
import { logEvent } from "./log";

const FIRST_CHECK_MS = 10_000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

type Lib = { autoUpdater: AppUpdater };

/** Windows installed app, or Linux started from an AppImage (the runtime sets APPIMAGE to its path; never log it). */
export function updaterSupported(platform: string, isPackaged: boolean, env: { APPIMAGE?: string }, releaseBuild: boolean): boolean {
  // Test builds are updated with git, never replaced by a release (owner, 2026-12-13).
  if (!isPackaged || !releaseBuild) return false;
  if (platform === "win32") return true;
  return platform === "linux" && typeof env.APPIMAGE === "string" && env.APPIMAGE !== "";
}

/** The only hosts the updater may reach: GitHub and where it serves release files from. */
const UPDATE_HOSTS = ["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"];

/** True for an https address on exactly one of the update hosts (no port, no login, no lookalike host). */
export function isAllowedUpdateUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const plain = parsed.port === "" && parsed.username === "" && parsed.password === "";
  return parsed.protocol === "https:" && plain && UPDATE_HOSTS.includes(parsed.hostname);
}

/** Denies every permission on the updater's own session and lets only update hosts through. */
export function lockUpdaterSession(ses: Pick<Session, "setPermissionRequestHandler" | "setPermissionCheckHandler" | "webRequest">): void {
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.webRequest.onBeforeRequest((details, callback) => {
    const allowed = isAllowedUpdateUrl(details.url);
    if (!allowed) logEvent("update", "blocked");
    callback({ cancel: !allowed });
  });
}

/** The few things we use of electron-updater's `autoUpdater`; tests pass a fake. */
export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  disableDifferentialDownload: boolean;
  logger: null;
  on(event: "update-available" | "update-downloaded", listener: (info: { version?: unknown }) => void): unknown;
  on(event: "update-not-available" | "error", listener: () => void): unknown;
  on(event: "download-progress", listener: (progress: { percent?: unknown }) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export interface UpdatesDeps {
  /** True only for the installed Windows app and the Linux AppImage. Anything else never loads the library. */
  supported: boolean;
  /** Loads the updater (with its network locked). Called once, before the first check. */
  loadUpdater: () => Promise<UpdaterLike>;
  /** Where the automatic-check setting lives, `<userData>/updates.json`. */
  settingsPath: string;
  /** Called with every new state, to push it to the window. */
  emit: (state: UpdateState) => void;
}

export interface UpdatesService {
  get(): UpdateState;
  /** A check the user asked for. Works with automatic checks off. */
  check(): Promise<UpdateState>;
  download(): Promise<UpdateState>;
  install(): void;
  autoCheck(): boolean;
  setAutoCheck(on: boolean): void;
  /** Starts the timer: a check 10 s after start, then every 4 hours. */
  start(): void;
  stop(): void;
}

/** A missing or unreadable file, or anything but `false`, means automatic checks are on. */
export function readAutoCheck(path: string): boolean {
  try {
    const data: unknown = JSON.parse(readFileSync(path, "utf8"));
    return !(typeof data === "object" && data !== null && (data as { autoCheck?: unknown }).autoCheck === false);
  } catch {
    return true;
  }
}

function writeAutoCheck(path: string, on: boolean): void {
  try {
    writeFileSync(path, JSON.stringify({ autoCheck: on }), { mode: 0o600 });
  } catch {
    // The choice still holds until the app closes; a setting is not worth an error.
  }
}

export function createUpdates(deps: UpdatesDeps): UpdatesService {
  let state: UpdateState = { kind: deps.supported ? "idle" : "unsupported" };
  let auto = readAutoCheck(deps.settingsPath);
  let version = "";
  let ready: Promise<UpdaterLike> | undefined;
  let first: ReturnType<typeof setTimeout> | undefined;
  let every: ReturnType<typeof setInterval> | undefined;

  function set(next: UpdateState): void {
    state = next;
    deps.emit(state);
  }

  /** Any library error ends here: the code and a fixed message, never the library's text. */
  function fail(): void {
    if (state.kind === "failed") return;
    logEvent("update", "failed", { code: "UPDATE_FAILED" });
    set({ kind: "failed" });
  }

  function shown(info: { version?: unknown }): string | undefined {
    return typeof info.version === "string" && UPDATE_VERSION.test(info.version) ? info.version : undefined;
  }

  function load(): Promise<UpdaterLike> {
    ready ??= deps.loadUpdater().then((u) => {
      u.autoDownload = false;
      u.autoInstallOnAppQuit = false;
      u.allowPrerelease = false;
      u.allowDowngrade = false;
      u.disableDifferentialDownload = true;
      u.logger = null;
      u.on("update-available", (info) => {
        const v = shown(info);
        if (!v) return fail();
        version = v;
        logEvent("update", "available", { version: v });
        set({ kind: "available", version: v });
      });
      u.on("update-not-available", () => set({ kind: "upToDate" }));
      u.on("download-progress", (p) => {
        if (state.kind !== "downloading") return;
        const percent = typeof p.percent === "number" && Number.isFinite(p.percent) ? Math.min(100, Math.max(0, Math.floor(p.percent))) : 0;
        set({ kind: "downloading", percent });
      });
      u.on("update-downloaded", (info) => {
        const v = shown(info);
        if (!v) return fail();
        version = v;
        logEvent("update", "downloaded", { version: v });
        set({ kind: "ready", version: v });
      });
      u.on("error", fail);
      return u;
    });
    return ready;
  }

  async function runCheck(): Promise<UpdateState> {
    set({ kind: "checking" });
    try {
      const u = await load();
      await u.checkForUpdates();
      logEvent("update", "checked");
      // The library says what it found through its events; silence means nothing new.
      if (state.kind === "checking") set({ kind: "upToDate" });
    } catch {
      fail();
    }
    return state;
  }

  /** The timer's check: skipped while anything else is going on. */
  async function timedCheck(): Promise<void> {
    if (!auto) return;
    if (state.kind === "idle" || state.kind === "upToDate" || state.kind === "failed") await runCheck();
  }

  return {
    get: () => state,

    async check() {
      if (state.kind === "unsupported") return state;
      if (state.kind === "checking" || state.kind === "downloading" || state.kind === "ready") throw new CodedError("BAD_REQUEST");
      return runCheck();
    },

    async download() {
      if (state.kind === "unsupported") return state;
      if (state.kind !== "available") throw new CodedError("BAD_REQUEST");
      set({ kind: "downloading", percent: 0 });
      try {
        const u = await load();
        await u.downloadUpdate();
      } catch {
        fail();
      }
      if ((state as UpdateState).kind === "failed") throw new CodedError("UPDATE_FAILED");
      return state;
    },

    install() {
      if (state.kind === "unsupported") return;
      if (state.kind !== "ready") throw new CodedError("BAD_REQUEST");
      logEvent("update", "installing", { version });
      load()
        .then((u) => u.quitAndInstall(false, true))
        .catch(fail);
    },

    autoCheck: () => auto,

    setAutoCheck(on) {
      auto = on;
      writeAutoCheck(deps.settingsPath, on);
    },

    start() {
      if (!deps.supported || first || every) return;
      first = setTimeout(() => {
        void timedCheck();
        every = setInterval(() => void timedCheck(), CHECK_EVERY_MS);
      }, FIRST_CHECK_MS);
    },

    stop() {
      clearTimeout(first);
      clearInterval(every);
      first = undefined;
      every = undefined;
    },
  };
}

/** The real library, loaded only now, with its own network session locked down first. */
export async function loadElectronUpdater(): Promise<UpdaterLike> {
  // electron-updater is CommonJS: under ESM its exports sit on `default`.
  const mod = (await import("electron-updater")) as unknown as Partial<Lib> & { default?: Lib };
  const autoUpdater = mod.autoUpdater ?? mod.default?.autoUpdater;
  if (!autoUpdater) throw new Error("updater missing");
  lockUpdaterSession(autoUpdater.netSession);
  return autoUpdater as unknown as UpdaterLike;
}
