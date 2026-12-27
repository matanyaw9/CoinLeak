// App entry: hardening, data folder, the open CoinLeak file, IPC, and the one window.

import { app, BrowserWindow, dialog, Menu, nativeTheme, session } from "electron";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ingest } from "@core/ledger";
import { ERROR_MESSAGES, toAppError } from "@shared/errors";
import { NEWS_VERSION, type DevBuild } from "@shared/types";
import { createDocuments, fileFromArgs, type Documents } from "./documents";
import { createHandlers } from "./handlers";
import { createInstaller } from "./install";
import { framesOf, initLog, logEvent } from "./log";
import { coinleakFile, macMenu } from "./mac";
import { emit, registerIpc } from "./ipc";
import { runSync } from "./sync";
import { removeLeftoverProfiles } from "./sync/browser";
import { createSyncService, quitAfterSync } from "./sync-service";
import { isAppUrl, APP_ORIGIN } from "./policy";
import { registerAppScheme, serveAppFiles } from "./protocol";
import { hardenAllWebContents, hardenSession } from "./security";
import { openAtStartup } from "./startup";
import { createUpdates, loadElectronUpdater, updaterSupported } from "./updates";
import { createWhatsNew } from "./whats-new";

const dev = !app.isPackaged;
// Set at build time (electron.vite.config.ts): true only in release workflow builds.
declare const __COINLEAK_RELEASE__: boolean;
declare const __COINLEAK_BUILD__: DevBuild | null;
const devServerUrl = dev ? process.env["ELECTRON_RENDERER_URL"] : undefined;
const here = import.meta.dirname;

// Dev runs keep their own data so experiments never touch real data.
if (dev) app.setPath("userData", join(app.getPath("appData"), "CoinLeak-dev"));
// Spec 58: a dev run is "coinleak-dev" to the desktop, so it never groups with the installed app.
if (dev && process.platform === "linux") app.setDesktopName("coinleak-dev.desktop");
const screenshotRun = dev && Boolean(process.env["COINLEAK_SCREENSHOT"]);
// Screenshot runs use a fresh temp folder with only the demo open, and
// never open (and migrate) the dev database: a branch build once stamped a
// migration number main did not have.
const dataDir =
  screenshotRun
    ? mkdtempSync(join(tmpdir(), "coinleak-shot-"))
    : (process.env["COINLEAK_DATA_DIR"] ?? join(app.getPath("userData"), "data"));

// Before anything writes there: a data folder means CoinLeak ran here before (spec 69).
const ranBefore = existsSync(dataDir);
initLog(dataDir, app.getVersion());
// Log where an uncaught error came from (our own frames only). The monitor
// only watches: it does not stop Electron from handling the error as before.
process.on("uncaughtExceptionMonitor", (error, origin) => {
  logEvent("app", "uncaught", { via: origin === "unhandledRejection" ? "rejection" : "exception", frames: framesOf(error) });
});

app.enableSandbox();
registerAppScheme();
hardenAllWebContents(devServerUrl);

let documents: Documents | undefined;
let mainWindow: BrowserWindow | undefined;
/** A file asked for from outside before this instance was ready. */
let waitingFile: string | null = null;

// Spec 60: a Mac hands over a double-clicked file here, not on the command
// line, and can do so before `ready`: so listen from the start.
if (process.platform === "darwin") {
  app.on("open-file", (event, path) => {
    event.preventDefault();
    const file = coinleakFile(path);
    if (!file) return;
    logEvent("file", "open_file");
    openAsked(file);
  });
}

/** A second start or a double-click: opens its file, if any, and brings the window forward. */
function openAsked(file: string | null): void {
  if (file) {
    if (documents) documents.openFromOutside(file);
    else waitingFile = file;
  }
  // The window can be gone while a quit still waits for the sync to stop.
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

// Dev screenshot runs skip the single-instance lock: it needs a local socket,
// which sandboxed tooling cannot open. Packaged builds always take the lock.
if (!screenshotRun && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv, workingDirectory) => openAsked(fileFromArgs(argv, workingDirectory)));
  app.whenReady().then(start).catch(failedToStart);
}

/** Never a hidden app with no window: say so and quit. The code only, never the error's text. */
function failedToStart(e: unknown): void {
  logEvent("app", "start_failed", { code: toAppError(e).code });
  dialog.showErrorBox("CoinLeak could not start", ERROR_MESSAGES.UNKNOWN);
  app.quit();
}

/** Runs a background file task: a failure is logged by its code, never thrown at Electron. */
function quietly(task: () => void): void {
  try {
    task();
  } catch (e) {
    logEvent("file", "check_failed", { code: toAppError(e).code });
  }
}

function start(): void {
  hardenSession(session.defaultSession, devServerUrl);
  serveAppFiles(join(here, "../renderer"));
  // Linux and Windows keep the menu they have.
  if (process.platform === "darwin") Menu.setApplicationMenu(Menu.buildFromTemplate(macMenu()));
  // A quit mid-sync can leave a browser profile with bank cookies. Before any
  // sync can run, remove them all. Not on screenshot runs: they hold no lock,
  // so a sync of another running copy could own one.
  if (!screenshotRun) removeLeftoverProfiles();

  const docs = createDocuments({
    dataDir,
    isSyncing: () => sync.isRunning(),
    onReplaced: () => mainWindow?.webContents.reload(),
    onState: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) emit(mainWindow.webContents, "file:state", state);
    },
  });
  const sync = createSyncService({
    getDb: () => docs.getDb(),
    runSync,
    ingest,
    emit: (progress) => {
      logEvent("sync", "stage", { provider: progress.provider, stage: progress.stage });
      // A sync cancelled by quitting reports after its window is gone.
      if (mainWindow && !mainWindow.isDestroyed()) emit(mainWindow.webContents, "sync:progress", progress);
    },
  });
  // Screenshot runs show the real app on made-up data: only the demo.
  if (screenshotRun) {
    openAtStartup(() => docs.openDemo());
  } else {
    openAtStartup(() => docs.openAtStart(waitingFile ?? fileFromArgs(process.argv, process.cwd())));
  }
  documents = docs;
  const timer = setInterval(() => quietly(() => docs.tick()), 500);
  app.on("browser-window-focus", () => quietly(() => docs.check()));

  app.on("before-quit", quitAfterSync(sync, () => app.quit()));
  // spec 51: in-app updates, only in released Windows and AppImage builds (never in dev, test or screenshot runs).
  const updates = createUpdates({
    supported: updaterSupported(process.platform, app.isPackaged, process.env, __COINLEAK_RELEASE__),
    loadUpdater: loadElectronUpdater,
    settingsPath: join(app.getPath("userData"), "updates.json"),
    emit: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) emit(mainWindow.webContents, "updates:state", state);
    },
  });
  app.on("will-quit", () => {
    updates.stop();
    clearInterval(timer);
    // Not on window-all-closed: a running sync may still be saving what it downloaded.
    quietly(() => docs.close());
  });
  const handlers = createHandlers({
    version: app.getVersion(),
    dataDir,
    dev,
    releaseBuild: __COINLEAK_RELEASE__,
    build: __COINLEAK_BUILD__,
    sync,
    updates,
    whatsNew: screenshotRun
      ? undefined
      : createWhatsNew({ path: join(app.getPath("userData"), "whats-new.json"), newsVersion: NEWS_VERSION, ranBefore }),
    documents: docs,
    installer: installer(docs, () => sync.isRunning()),
    reloadWindow: () => mainWindow?.webContents.reload(),
    // "Delete everything" (spec 23): what the window kept in Electron's own storage.
    clearWindowStorage: async () => {
      await session.defaultSession.clearStorageData();
      await session.defaultSession.clearCache();
    },
  });
  registerIpc(handlers, (url) => isAppUrl(url, devServerUrl));
  mainWindow = createWindow();
  updates.start();
}

/** Spec 58: install and uninstall, with the Electron parts they need. */
function installer(docs: Documents, isSyncing: () => boolean) {
  return createInstaller({
    platform: process.platform,
    isPackaged: app.isPackaged,
    env: process.env,
    home: app.getPath("home"),
    execPath: process.execPath,
    dataDir,
    userData: app.getPath("userData"),
    assetsDir: join(process.resourcesPath, "desktop"),
    documents: docs,
    isSyncing,
    run: (command, args) => {
      // Without the AppImage's own libraries, which system tools must not load.
      const env = { ...process.env, LD_LIBRARY_PATH: undefined };
      execFileSync(command, args, { stdio: "ignore", timeout: 10_000, env });
    },
    // Starts the new file once this one has quit.
    relaunch: (execPath) => {
      app.relaunch({ execPath });
      app.quit();
    },
    sayUninstalled: async (leftover) => {
      const options = {
        type: "info" as const,
        message: "CoinLeak is uninstalled",
        detail: leftover.length > 0 ? `These files could not be removed:\n${leftover.join("\n")}` : "",
        buttons: ["Close"],
      };
      const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
      await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
    },
    exit: () => app.exit(0),
    startDetached: (path) => spawn(path, [], { detached: true, stdio: "ignore" }).unref(),
    quit: () => app.quit(),
  });
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: dev ? "CoinLeak (dev)" : "CoinLeak",
    backgroundColor: "#FCF7ED",
    autoHideMenuBar: true,
    // The logo for the window and the Linux dock (spec 15). build/ sits next to
    // out/ in the repo, and electron-builder.yml packs build/icon.png into app.asar
    // at the same place (spec 29), so this one path works in both.
    icon: join(here, "../../build/icon.png"),
    webPreferences: {
      preload: join(here, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      devTools: dev,
    },
  });
  if (dev) {
    // The page sets its own title (open file name); mark it so a dev window is
    // never mistaken for the installed app running next to it.
    win.on("page-title-updated", (event, title) => {
      event.preventDefault();
      win.setTitle(`${title} (dev)`);
    });
  }
  const shotPath = dev ? process.env["COINLEAK_SCREENSHOT"] : undefined;
  if (shotPath) {
    // Dev aid: `COINLEAK_SCREENSHOT=out.png npm run preview` saves the window and quits.
    win.webContents.once("did-finish-load", () => {
      setTimeout(() => {
        void win.webContents.capturePage().then((img) => {
          writeFileSync(shotPath, img.toPNG());
          app.quit();
        });
      }, Number(process.env["COINLEAK_SCREENSHOT_DELAY"] ?? 1500));
    });
  } else {
    win.once("ready-to-show", () => win.show());
  }
  // Dev aids for screenshots: start on a route, force a theme.
  const route = dev ? (process.env["COINLEAK_START_ROUTE"] ?? "") : "";
  const theme = dev ? process.env["COINLEAK_THEME"] : undefined;
  if (theme === "light" || theme === "dark") nativeTheme.themeSource = theme;
  void win.loadURL(`${devServerUrl ?? `${APP_ORIGIN}/index.html`}${route ? `#${route}` : ""}`);
  return win;
}

app.on("window-all-closed", () => app.quit());
