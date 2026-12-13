// Spec 58: install and uninstall on a made-up home folder in $TMPDIR. Nothing
// here reads the real home folder or XDG_DATA_HOME, and no system tool runs.

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileState, InstallState } from "@shared/types";
import { createInstaller, isRemovable, locations, moveFile, readRecord, writeRecord, type InstallerDeps } from "./install";

// The AppImage install is Linux only: its file paths are Linux paths, so those tests skip on Windows.
const onLinuxPaths = process.platform !== "win32";

const BUILD = resolve(import.meta.dirname, "../../build");

let root: string;
let home: string;
let dataDir: string;
let userData: string;
let download: string;
let calls: string[];
let open: FileState["open"];
let recent: FileState["recent"];
let syncing: boolean;
let done: Promise<void>;

const put = (path: string, text = "x") => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

function setup(over: Partial<InstallerDeps> = {}) {
  let finish: () => void = () => undefined;
  done = new Promise((r) => (finish = r));
  const deps: InstallerDeps = {
    platform: "linux",
    isPackaged: true,
    env: { APPIMAGE: download },
    home,
    execPath: join(root, "program", "coinleak"),
    dataDir,
    userData,
    assetsDir: BUILD,
    documents: {
      state: () => ({ open, recent, oldProfiles: [], notices: [] }),
      flush: () => void calls.push("flush"),
      close: () => void calls.push("close"),
      deleteAll: () => {
        calls.push("deleteAll");
        rmSync(join(dataDir, "working"), { recursive: true, force: true });
        rmSync(join(dataDir, "recent.json"), { force: true });
      },
    },
    isSyncing: () => syncing,
    run: (command) => void calls.push(command),
    relaunch: (path) => void calls.push(`relaunch ${path}`),
    sayUninstalled: () => {
      calls.push("said");
      return Promise.resolve();
    },
    exit: () => {
      calls.push("exit");
      finish();
    },
    startDetached: (path) => void calls.push(`start ${path}`),
    quit: () => void calls.push("quit"),
    ...over,
  };
  return { installer: createInstaller(deps), env: deps.env };
}

function appImageState(installer: ReturnType<typeof setup>["installer"]) {
  const state: InstallState = installer.state();
  if (state.kind !== "appImage") throw new Error(`expected an AppImage run, got ${state.kind}`);
  return state;
}

const at = () => locations(home, undefined);
const installedFiles = () => [at().appImage, at().entry, ...at().icons, at().mimeFile];

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  root = mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-install-"));
  home = join(root, "home");
  userData = join(home, ".config/coinleak");
  dataDir = join(userData, "data");
  download = join(home, "Downloads/CoinLeak.AppImage");
  mkdirSync(dataDir, { recursive: true });
  put(download, "appimage");
  chmodSync(download, 0o755);
  calls = [];
  open = null;
  recent = [];
  syncing = false;
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

describe.runIf(onLinuxPaths)("locations", () => {
  it("lists every path under the home folder by default", () => {
    const l = locations("/home/dana", undefined);
    expect(l.appImage).toBe("/home/dana/Applications/CoinLeak.AppImage");
    expect(l.entry).toBe("/home/dana/.local/share/applications/coinleak.desktop");
    expect(l.mimeFile).toBe("/home/dana/.local/share/mime/packages/coinleak.xml");
    expect(l.icons).toContain("/home/dana/.local/share/icons/hicolor/48x48/apps/coinleak.png");
    expect(l.icons).toContain("/home/dana/.local/share/icons/hicolor/scalable/apps/coinleak.svg");
    expect(l.icons).toHaveLength(9);
  });

  it("follows XDG_DATA_HOME, and ignores a relative one", () => {
    expect(locations("/home/dana", "/home/dana/share").entry).toBe("/home/dana/share/applications/coinleak.desktop");
    expect(locations("/home/dana", "share").share).toBe("/home/dana/.local/share");
    expect(locations("/home/dana", "").share).toBe("/home/dana/.local/share");
  });
});

describe.runIf(onLinuxPaths)("install.json", () => {
  it("reads back what was written, and reads nothing from a missing or broken file", () => {
    const none = { appImage: null, files: [], declined: null };
    expect(readRecord(dataDir)).toEqual(none);
    const record = { appImage: "/a", files: ["/a", "/b"], declined: null };
    writeRecord(dataDir, record);
    expect(readRecord(dataDir)).toEqual(record);
    writeFileSync(join(dataDir, "install.json"), "{ not json");
    expect(readRecord(dataDir)).toEqual(none);
    writeFileSync(join(dataDir, "install.json"), "null");
    expect(readRecord(dataDir)).toEqual(none);
  });
});

describe.runIf(onLinuxPaths)("what may be removed", () => {
  it("only paths inside the home folder, and never a CoinLeak file", () => {
    expect(isRemovable("/home/dana/Applications/CoinLeak.AppImage", "/home/dana")).toBe(true);
    for (const path of [
      "/home/dana",
      "/home/danax/file",
      "/home/dana/../erin/file",
      "/usr/share/applications/coinleak.desktop",
      "relative/file",
      "/home/dana/money.coinleak",
      "/home/dana/money.CoinLeak",
    ]) {
      expect(isRemovable(path, "/home/dana"), path).toBe(false);
    }
  });
});

describe.runIf(onLinuxPaths)("moveFile", () => {
  it("copies then deletes when a rename cannot cross disks", () => {
    const target = join(root, "other/CoinLeak.AppImage");
    mkdirSync(dirname(target), { recursive: true });
    moveFile(download, target, () => {
      throw Object.assign(new Error("cross-device"), { code: "EXDEV" });
    });
    expect(readFileSync(target, "utf8")).toBe("appimage");
    expect(existsSync(download)).toBe(false);
    expect(existsSync(`${target}.part`)).toBe(false);
  });
});

describe("what this run can offer", () => {
  it("nothing to ask in dev, on Windows or without an AppImage", () => {
    expect(setup({ isPackaged: false }).installer.state()).toEqual({ kind: "dev" });
    expect(setup({ isPackaged: false, platform: "win32" }).installer.state()).toEqual({ kind: "none" });
    expect(setup({ platform: "win32" }).installer.state()).toEqual({ kind: "windows" });
    expect(setup({ env: {} }).installer.state()).toEqual({ kind: "none" });
    expect(() => setup({ isPackaged: false }).installer.install()).toThrow();
  });

  it("asks on the first run of an AppImage, and not again after Not now", () => {
    const { installer } = setup();
    expect(appImageState(installer)).toMatchObject({ installed: false, ask: true });
    installer.decline();
    expect(appImageState(installer)).toMatchObject({ installed: false, ask: false });
    // Another file is another question.
    expect(appImageState(setup({ env: { APPIMAGE: join(home, "new.AppImage") } }).installer).ask).toBe(true);
  });
});

describe.runIf(onLinuxPaths)("install", () => {
  it("moves the file, writes the entry, icons and file type, records them and restarts from there", () => {
    const { installer, env } = setup();
    expect(installer.install()).toEqual({ problem: null, restarting: true });

    const target = join(home, "Applications/CoinLeak.AppImage");
    expect(readFileSync(target, "utf8")).toBe("appimage");
    expect(existsSync(download)).toBe(false);
    expect(env.APPIMAGE).toBe(target);
    for (const file of installedFiles()) expect(existsSync(file), file).toBe(true);
    const entry = readFileSync(at().entry, "utf8");
    expect(entry).toContain(`Exec="${target}" %f\n`);
    expect(entry).toContain("MimeType=application/x-coinleak;\n");
    expect(readRecord(dataDir)).toEqual({ appImage: target, files: installedFiles(), declined: null });
    expect(calls).toEqual(["flush", "update-mime-database", "update-desktop-database", "xdg-mime", `relaunch ${target}`]);
    expect(appImageState(installer)).toMatchObject({ installed: true, ask: false });
  });

  it("uses XDG_DATA_HOME when it is set", () => {
    const share = join(home, "share");
    setup({ env: { APPIMAGE: download, XDG_DATA_HOME: share } }).installer.install();
    expect(existsSync(join(share, "applications/coinleak.desktop"))).toBe(true);
    expect(existsSync(join(home, ".local"))).toBe(false);
  });

  it("changes nothing when the launcher folder is outside the home folder", () => {
    const share = join(root, "elsewhere");
    const { installer } = setup({ env: { APPIMAGE: download, XDG_DATA_HOME: share } });
    expect(installer.install()).toEqual({ problem: "outside_home", restarting: false });
    expect(existsSync(share)).toBe(false);
    expect(existsSync(download)).toBe(true);
  });

  it("does not replace a file it did not write", () => {
    put(at().appImage, "someone else's");
    expect(setup().installer.install()).toEqual({ problem: "target_taken", restarting: false });
    expect(readFileSync(at().appImage, "utf8")).toBe("someone else's");
    expect(existsSync(download)).toBe(true);
    expect(existsSync(at().entry)).toBe(false);
    expect(calls).toEqual([]);
  });

  it("replaces the file an earlier install wrote", () => {
    setup().installer.install();
    put(download, "newer");
    expect(setup().installer.install().problem).toBeNull();
    expect(readFileSync(at().appImage, "utf8")).toBe("newer");
  });

  it("running from Applications already: installs in place and does not restart", () => {
    put(at().appImage, "appimage");
    const { installer } = setup({ env: { APPIMAGE: at().appImage } });
    expect(installer.install()).toEqual({ problem: null, restarting: false });
    expect(existsSync(at().entry)).toBe(true);
    expect(calls.some((c) => c.startsWith("relaunch"))).toBe(false);
  });

  it("refuses while a sync runs", () => {
    syncing = true;
    expect(() => setup().installer.install()).toThrow("SYNC_IN_PROGRESS");
    expect(existsSync(download)).toBe(true);
  });
});

describe("uninstall", () => {
  /** Installed, and running from there. */
  function installed(over: Partial<InstallerDeps> = {}) {
    setup().installer.install();
    calls = [];
    return setup({ env: { APPIMAGE: at().appImage }, ...over }).installer;
  }

  it.runIf(onLinuxPaths)("lists exactly what goes, what the checkbox removes and where the files stay", () => {
    recent = [
      { name: "Home", folder: join(home, "Sync/money"), missing: false },
      { name: "Old", folder: join(home, "Sync/money"), missing: false },
      { name: "USB", folder: "/media/dana/USB", missing: true },
    ];
    const state = appImageState(installed());
    expect(state.remove.app).toEqual(["~/Applications/CoinLeak.AppImage"]);
    expect(state.remove.entry).toEqual(["~/.local/share/applications/coinleak.desktop"]);
    expect(state.remove.icons).toHaveLength(9);
    expect(state.remove.fileType).toEqual(["~/.local/share/mime/packages/coinleak.xml"]);
    expect(state.dataFolders).toEqual(["~/.config/coinleak"]);
    expect(state.fileFolders).toEqual(["~/Sync/money", "/media/dana/USB"]);
  });

  it.runIf(onLinuxPaths)("removes the listed files and nothing else, keeps the settings, and quits", async () => {
    const installer = installed();
    const others = [
      join(home, "Applications/Other.AppImage"),
      join(home, ".local/share/applications/other.desktop"),
      join(home, ".local/share/icons/hicolor/48x48/apps/other.png"),
      join(userData, "updates.json"),
      join(home, "money.coinleak"),
    ];
    for (const path of others) put(path);

    expect(installer.uninstall(false)).toEqual({ problem: null });
    await done;
    for (const file of installedFiles()) expect(existsSync(file), file).toBe(false);
    for (const path of others) expect(existsSync(path), path).toBe(true);
    expect(existsSync(join(dataDir, "install.json"))).toBe(false);
    expect(calls).toEqual(["flush", "update-mime-database", "update-desktop-database", "said", "close", "exit"]);
  });

  it.runIf(onLinuxPaths)("refuses any recorded path outside the home folder or ending in .coinleak", async () => {
    const installer = installed();
    const outside = join(root, "outside.txt");
    const mine = join(home, "money.coinleak");
    put(outside);
    put(mine);
    const record = readRecord(dataDir);
    writeRecord(dataDir, { ...record, files: [...record.files, outside, mine, join(home, "Applications")] });

    installer.uninstall(false);
    await done;
    expect(existsSync(outside)).toBe(true);
    expect(existsSync(mine)).toBe(true);
    expect(existsSync(dirname(at().appImage))).toBe(true);
    expect(existsSync(at().appImage)).toBe(false);
  });

  it.runIf(onLinuxPaths)("keeps the icons and file type the dev entry also uses", async () => {
    const installer = installed();
    put(join(home, ".local/share/applications/coinleak-dev.desktop"));
    expect(appImageState(installer).remove.icons).toEqual([]);
    expect(appImageState(installer).remove.fileType).toEqual([]);
    installer.uninstall(false);
    await done;
    for (const file of [...at().icons, at().mimeFile]) expect(existsSync(file), file).toBe(true);
    expect(existsSync(at().entry)).toBe(false);
    expect(existsSync(at().appImage)).toBe(false);
  });

  it.runIf(onLinuxPaths)("with the box ticked, deletes settings and working copies but never a CoinLeak file", async () => {
    const installer = installed();
    put(join(userData, "updates.json"));
    put(join(userData, "Local Storage/leveldb/000003.log"));
    put(join(dataDir, "working/0123456789abcdef.json"), '{"dirty":false}');
    const stray = join(userData, "data/kept.coinleak");
    put(stray);
    const elsewhere = join(home, "Documents");
    put(join(elsewhere, "note.txt"));
    symlinkSync(elsewhere, join(userData, "link"));

    installer.uninstall(true);
    await done;
    expect(existsSync(stray)).toBe(true);
    expect(existsSync(join(userData, "updates.json"))).toBe(false);
    expect(existsSync(join(userData, "Local Storage"))).toBe(false);
    expect(existsSync(join(userData, "link"))).toBe(false);
    expect(existsSync(join(elsewhere, "note.txt"))).toBe(true);
    expect(calls).toContain("deleteAll");
  });

  it.runIf(onLinuxPaths)("a data folder moved elsewhere is never removed whole", async () => {
    const moved = join(home, "Documents");
    setup({ dataDir: moved }).installer.install();
    put(join(moved, "note.txt"));
    const installer = setup({ env: { APPIMAGE: at().appImage }, dataDir: moved }).installer;
    expect(appImageState(installer).dataFolders).toEqual(["~/.config/coinleak", "~/Documents"]);
    installer.uninstall(true);
    await done;
    expect(existsSync(join(moved, "note.txt"))).toBe(true);
    expect(existsSync(userData)).toBe(false);
  });

  it.runIf(onLinuxPaths)("does not delete the working copies while a change never reached its file", () => {
    const installer = installed();
    put(join(dataDir, "working/0123456789abcdef.json"), '{"dirty":true}');
    expect(installer.uninstall(true)).toEqual({ problem: "unsaved" });
    rmSync(join(dataDir, "working"), { recursive: true });
    open = { name: "Home", demo: false, save: "failed", conflict: false };
    expect(installer.uninstall(true)).toEqual({ problem: "unsaved" });
    for (const file of installedFiles()) expect(existsSync(file)).toBe(true);
    // Keeping the data loses nothing, so that is still allowed.
    expect(installer.uninstall(false)).toEqual({ problem: null });
  });

  it.runIf(onLinuxPaths)("refuses while a sync runs, and when nothing is installed", () => {
    expect(() => setup().installer.uninstall(false)).toThrow("BAD_REQUEST");
    const installer = installed();
    syncing = true;
    expect(() => installer.uninstall(false)).toThrow("SYNC_IN_PROGRESS");
    expect(existsSync(at().appImage)).toBe(true);
  });

  it("on Windows opens the uninstaller next to the app, then quits", () => {
    const { installer } = setup({ platform: "win32" });
    expect(() => installer.uninstall(false)).toThrow("UNKNOWN");
    const uninstaller = join(root, "program/Uninstall CoinLeak.exe");
    put(uninstaller);
    installer.uninstall(false);
    expect(calls).toEqual(["flush", `start ${uninstaller}`, "quit"]);
  });
});
