// Install from the AppImage and uninstall (spec 58): where everything goes, the
// install.json record of what was written, and the steps of both. No Electron
// here (index.ts passes those parts in) and the home folder comes in as a
// value. Logs fixed codes and counts only, never a path.

import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { CodedError, toAppError } from "@shared/errors";
import type { InstallResult, InstallState, UninstallResult } from "@shared/types";
import {
  APP_ID,
  DEV_ID,
  MIME_TYPE,
  appImageEntry,
  entryPath,
  sharedFiles,
  writeEntry,
  writeSharedFiles,
} from "../../scripts/desktop-entry";
import type { Documents } from "./documents";
import { logEvent } from "./log";

const RECORD_FILE = "install.json";

// ---- where everything goes ----

export interface Locations {
  /** XDG_DATA_HOME, `~/.local/share` when unset. */
  share: string;
  appImage: string;
  entry: string;
  icons: string[];
  mimeFile: string;
}

export function locations(home: string, xdgDataHome: string | undefined): Locations {
  // The XDG rule: a relative value counts as unset.
  const share = xdgDataHome && isAbsolute(xdgDataHome) ? xdgDataHome : join(home, ".local/share");
  const { icons, mimeFile } = sharedFiles(share);
  return {
    share,
    appImage: join(home, "Applications", "CoinLeak.AppImage"),
    entry: entryPath(share, APP_ID),
    icons: icons.map((i) => i.to),
    mimeFile,
  };
}

// ---- install.json ----

export interface InstallRecord {
  /** The installed app file, or null when not installed. */
  appImage: string | null;
  /** Every file install wrote. Uninstall removes these and nothing else. */
  files: string[];
  /** The AppImage the user answered "Not now" for. */
  declined: string | null;
}

const NOT_INSTALLED: InstallRecord = { appImage: null, files: [], declined: null };

/** A missing or unreadable record is "nothing installed". */
export function readRecord(dataDir: string): InstallRecord {
  try {
    const data = JSON.parse(readFileSync(join(dataDir, RECORD_FILE), "utf8")) as Partial<InstallRecord> | null;
    return {
      appImage: typeof data?.appImage === "string" ? data.appImage : null,
      files: Array.isArray(data?.files) ? data.files.filter((f) => typeof f === "string") : [],
      declined: typeof data?.declined === "string" ? data.declined : null,
    };
  } catch {
    return NOT_INSTALLED;
  }
}

export function writeRecord(dataDir: string, record: InstallRecord): void {
  const path = join(dataDir, RECORD_FILE);
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  writeFileSync(`${path}.tmp`, `${JSON.stringify(record)}\n`, { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}

// ---- paths ----

/** True for a path strictly inside `folder`, compared as text. */
function isInside(path: string, folder: string): boolean {
  const rest = relative(folder, path);
  return rest !== "" && rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

const isCoinLeakFile = (path: string): boolean => path.toLowerCase().endsWith(".coinleak");

/** The guard on every removal: inside the home folder and never a CoinLeak file. */
export function isRemovable(path: string, home: string): boolean {
  return isAbsolute(path) && isInside(resolve(path), home) && !isCoinLeakFile(path);
}

/** The same file, links followed. */
function samePath(a: string, b: string): boolean {
  const real = (path: string) => {
    try {
      return realpathSync(path);
    } catch {
      return resolve(path);
    }
  };
  return real(a) === real(b);
}

function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/** Renames, or across disks (and from a read-only one) copies and then deletes. */
export function moveFile(source: string, target: string, rename: (from: string, to: string) => void = renameSync): void {
  try {
    rename(source, target);
    return;
  } catch {
    // Another disk, or a folder we cannot take it out of.
  }
  const part = `${target}.part`;
  try {
    copyFileSync(source, part);
    chmodSync(part, 0o755);
    renameSync(part, target);
  } finally {
    rmSync(part, { force: true });
  }
  try {
    unlinkSync(source);
  } catch {
    // It stays where it was; the installed copy is the one in use.
  }
}

/** Removes a folder's files, links and empty folders, keeping every `.coinleak` file. Links are not followed. */
function removeFolderKeepingFiles(folder: string): void {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) removeFolderKeepingFiles(path);
    else if (!isCoinLeakFile(entry.name)) rmSync(path, { force: true });
  }
  removeIfEmpty(folder);
}

function removeIfEmpty(folder: string): void {
  try {
    rmdirSync(folder);
  } catch {
    // Not empty (a CoinLeak file stays), or a link to elsewhere.
  }
}

// ---- the steps ----

export interface InstallerDeps {
  platform: string;
  isPackaged: boolean;
  /** `process.env`: APPIMAGE is moved along with the file. */
  env: { APPIMAGE?: string; XDG_DATA_HOME?: string };
  home: string;
  /** This app's own program file (Windows looks for its uninstaller next to it). */
  execPath: string;
  dataDir: string;
  /** Electron's folder for the app: window settings, and the data folder unless moved. */
  userData: string;
  /** The icons shipped with the app: `icons/*.png` and `icon.svg`. */
  assetsDir: string;
  documents: Pick<Documents, "state" | "flush" | "close" | "deleteAll">;
  isSyncing(): boolean;
  /** Runs a system tool; failures are ignored. */
  run(command: string, args: string[]): void;
  /** Starts the installed file and closes this one. */
  relaunch(execPath: string): void;
  /** Says it is done; `leftover` are files that could not be removed. */
  sayUninstalled(leftover: string[]): Promise<void>;
  /** Quits at once, writing nothing more. */
  exit(): void;
  /** Starts a program that outlives this app. */
  startDetached(path: string): void;
  quit(): void;
}

export interface Installer {
  state(): InstallState;
  install(): InstallResult;
  decline(): void;
  uninstall(deleteData: boolean): UninstallResult;
}

export function createInstaller(deps: InstallerDeps): Installer {
  const { home, dataDir, env, documents } = deps;
  const where = () => locations(home, env.XDG_DATA_HOME);
  const short = (path: string) => (isInside(path, home) ? `~${path.slice(home.length)}` : path);

  function kind(): "none" | "dev" | "windows" | "appImage" {
    if (!deps.isPackaged) return deps.platform === "linux" ? "dev" : "none";
    if (deps.platform === "win32") return "windows";
    return deps.platform === "linux" && env.APPIMAGE ? "appImage" : "none";
  }

  const isInstalled = (record: InstallRecord): boolean =>
    record.appImage !== null && existsSync(record.appImage) && existsSync(where().entry);

  /** What uninstall removes now. The dev entry keeps the icons and file type it shares. */
  function removalList(record: InstallRecord): string[] {
    const { share, icons, mimeFile } = where();
    const shared = existsSync(entryPath(share, DEV_ID)) ? [...icons, mimeFile] : [];
    return record.files.filter((f) => isRemovable(f, home) && !shared.includes(f) && exists(f));
  }

  /** The folders "also delete settings and working copies" removes. */
  function dataFolders(): string[] {
    // Only a folder of our own name is ever removed whole.
    const own = /^coinleak/i.test(basename(deps.userData)) && isRemovable(deps.userData, home);
    if (!own) return [dataDir];
    return isInside(dataDir, deps.userData) || dataDir === deps.userData ? [deps.userData] : [deps.userData, dataDir];
  }

  /** True while some change has not reached its CoinLeak file, open now or earlier. */
  function hasUnsaved(): boolean {
    const open = documents.state().open;
    if (open && (open.save !== "saved" || open.conflict)) return true;
    const working = join(dataDir, "working");
    if (!existsSync(working)) return false;
    return readdirSync(working)
      .filter((name) => name.endsWith(".json"))
      .some((name) => {
        try {
          return (JSON.parse(readFileSync(join(working, name), "utf8")) as { dirty?: unknown }).dirty === true;
        } catch {
          return false;
        }
      });
  }

  /** Tells the desktop to look again. All best effort. */
  function refresh(makeDefault: boolean): void {
    const { share } = where();
    const hicolor = join(share, "icons/hicolor");
    const commands: [string, string[]][] = [
      ["update-mime-database", [join(share, "mime")]],
      ["update-desktop-database", [join(share, "applications")]],
      // Only an icon cache that is already there: a stale one would hide the new icons.
      ...(existsSync(join(hicolor, "icon-theme.cache")) ? [["gtk-update-icon-cache", ["-f", "-t", hicolor]] as [string, string[]]] : []),
      ...(makeDefault ? [["xdg-mime", ["default", `${APP_ID}.desktop`, MIME_TYPE]] as [string, string[]]] : []),
    ];
    for (const [command, args] of commands) {
      try {
        deps.run(command, args);
      } catch {
        // Not installed or not needed: the desktop rescans on its own.
      }
    }
  }

  function refuseWhileSyncing(): void {
    if (deps.isSyncing()) throw new CodedError("SYNC_IN_PROGRESS");
  }

  function uninstallAppImage(deleteData: boolean): UninstallResult {
    const record = readRecord(dataDir);
    if (!isInstalled(record)) throw new CodedError("BAD_REQUEST");
    documents.flush();
    if (deleteData && hasUnsaved()) return { problem: "unsaved" };

    const leftover: string[] = [];
    let removed = 0;
    for (const file of removalList(record)) {
      try {
        // A file or a link, never a folder.
        unlinkSync(file);
        removed++;
      } catch (e) {
        logEvent("app", "install_failed", { code: toAppError(e).code });
        leftover.push(short(file));
      }
    }
    rmSync(join(dataDir, RECORD_FILE), { force: true });
    refresh(false);
    logEvent("app", "uninstall", { n: removed });

    void deps
      .sayUninstalled(leftover)
      .then(() => {
        documents.close();
        if (!deleteData) return;
        const folders = dataFolders();
        // By name, so a data folder moved somewhere with other things in it loses only ours.
        documents.deleteAll();
        for (const folder of folders) {
          if (folder === deps.userData) removeFolderKeepingFiles(folder);
          else removeIfEmpty(folder);
        }
      })
      .catch((e: unknown) => logEvent("app", "install_failed", { code: toAppError(e).code }))
      .finally(() => deps.exit());
    return { problem: null };
  }

  return {
    state() {
      const is = kind();
      if (is !== "appImage") return { kind: is };
      const record = readRecord(dataDir);
      const installed = isInstalled(record);
      const running = env.APPIMAGE ?? "";
      const named = (path: string | null) => path !== null && samePath(path, running);
      const files = installed ? removalList(record) : [];
      const { entry, mimeFile } = where();
      const isApp = (f: string) => f === record.appImage;
      return {
        kind: "appImage",
        installed,
        ask: !named(record.appImage) && !named(record.declined),
        remove: {
          app: files.filter(isApp).map(short),
          entry: files.filter((f) => f === entry).map(short),
          icons: files.filter((f) => !isApp(f) && f !== entry && f !== mimeFile).map(short),
          fileType: files.filter((f) => f === mimeFile).map(short),
        },
        dataFolders: dataFolders().map(short),
        fileFolders: [...new Set(documents.state().recent.map((r) => r.folder))].map(short),
      };
    },

    install() {
      if (kind() !== "appImage") throw new CodedError("BAD_REQUEST");
      refuseWhileSyncing();
      const source = env.APPIMAGE ?? "";
      const at = where();
      // The promise in the dialog: nothing outside the home folder changes.
      if (!isInside(at.share, home)) return { problem: "outside_home", restarting: false };
      const record = readRecord(dataDir);
      const inPlace = samePath(source, at.appImage);
      const ours = record.appImage !== null && samePath(record.appImage, at.appImage);
      if (!inPlace && !ours && exists(at.appImage)) return { problem: "target_taken", restarting: false };
      documents.flush();
      const files = [at.appImage, at.entry, ...at.icons, at.mimeFile];
      try {
        if (!inPlace) {
          mkdirSync(dirname(at.appImage), { recursive: true });
          moveFile(source, at.appImage);
          env.APPIMAGE = at.appImage;
        }
        chmodSync(at.appImage, 0o755);
        // The record first, so whatever gets written can be uninstalled.
        writeRecord(dataDir, { appImage: at.appImage, files, declined: null });
        writeSharedFiles(at.share, deps.assetsDir);
        // The entry last: with it CoinLeak counts as installed.
        writeEntry(at.share, APP_ID, appImageEntry(at.appImage));
      } catch (e) {
        logEvent("app", "install_failed", { code: toAppError(e).code });
        throw new CodedError("UNKNOWN");
      }
      refresh(true);
      logEvent("app", "install", { n: files.length });
      if (!inPlace) deps.relaunch(at.appImage);
      return { problem: null, restarting: !inPlace };
    },

    decline() {
      if (kind() !== "appImage") throw new CodedError("BAD_REQUEST");
      writeRecord(dataDir, { ...readRecord(dataDir), declined: env.APPIMAGE ?? null });
    },

    uninstall(deleteData) {
      const is = kind();
      if (is !== "windows" && is !== "appImage") throw new CodedError("BAD_REQUEST");
      refuseWhileSyncing();
      if (is === "appImage") return uninstallAppImage(deleteData);
      // Windows' own uninstaller, which the installer put next to the app.
      const uninstaller = join(dirname(deps.execPath), "Uninstall CoinLeak.exe");
      if (!existsSync(uninstaller)) throw new CodedError("UNKNOWN");
      documents.flush();
      deps.startDetached(uninstaller);
      logEvent("app", "uninstall");
      deps.quit();
      return { problem: null };
    },
  };
}
