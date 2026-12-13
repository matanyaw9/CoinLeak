import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  APP_ID,
  DEV_ID,
  appImageEntry,
  desktopEntry,
  entryPath,
  mimePackage,
  quoteArg,
  removeDevInstall,
  removeOldDevEntry,
  runsNpm,
  sharedFiles,
  writeEntry,
  writeSharedFiles,
} from "./desktop-entry";

const DEV = desktopEntry({ checkout: "/home/u/CoinLeak", node: "/usr/bin/node", npmCli: "/usr/lib/npm/bin/npm-cli.js" });
const RELEASE = appImageEntry("/home/u/Applications/CoinLeak.AppImage");

describe("desktopEntry", () => {
  it("runs this checkout's dev build and matches the dev window by its own app id", () => {
    expect(DEV).toContain('Exec="/usr/bin/node" "/usr/lib/npm/bin/npm-cli.js" "run" "dev" "--" "--" %f\n');
    expect(DEV).toContain("Path=/home/u/CoinLeak\n");
    expect(DEV).toContain("Name=CoinLeak (dev)\n");
    expect(DEV).toContain("Icon=coinleak\n");
    expect(DEV).toContain("StartupWMClass=coinleak-dev\n");
    expect(DEV.startsWith("[Desktop Entry]\n")).toBe(true);
  });

  it("spec 58: the dev entry has its own file name beside the installed app's", () => {
    expect(entryPath("/s", DEV_ID)).toBe(join("/s", "applications", "coinleak-dev.desktop"));
    expect(entryPath("/s", APP_ID)).toBe(join("/s", "applications", "coinleak.desktop"));
  });

  it("spec 53: an AppImage entry runs that file, with the same icon and window class", () => {
    const text = appImageEntry("/home/u/My Apps/CoinLeak.AppImage");
    expect(text).toContain('Exec="/home/u/My Apps/CoinLeak.AppImage" %f\n');
    expect(text).toContain("Name=CoinLeak\n");
    expect(text).toContain("Icon=coinleak\n");
    expect(text).toContain("StartupWMClass=coinleak\n");
    expect(text).not.toContain("Path=");
    expect(text).not.toContain("npm");
    expect(text.startsWith("[Desktop Entry]\n")).toBe(true);
  });

  it("spec 53: an AppImage path with quotes or a dollar sign stays one quoted argument", () => {
    expect(appImageEntry('/a/"b"/$c.AppImage')).toContain('Exec="/a/\\"b\\"/\\$c.AppImage" %f\n');
  });

  it("spec 56: opens .coinleak files", () => {
    expect(appImageEntry("/a.AppImage")).toContain("MimeType=application/x-coinleak;\n");
    expect(mimePackage()).toContain('<mime-type type="application/x-coinleak">');
    expect(mimePackage()).toContain('<glob pattern="*.coinleak"/>');
    expect(mimePackage()).toContain('<icon name="coinleak"/>');
  });

  it("quotes Exec arguments safely", () => {
    expect(quoteArg('a "b" $c `d` \\e')).toBe('"a \\"b\\" \\$c \\`d\\` \\\\e"');
  });

  it("spec 58: knows an entry that runs npm from one that runs an AppImage", () => {
    expect(runsNpm(DEV)).toBe(true);
    expect(runsNpm("Exec=npm run dev\n")).toBe(true);
    expect(runsNpm(RELEASE)).toBe(false);
    expect(runsNpm(appImageEntry("/home/npm/npm-stuff/CoinLeak.AppImage"))).toBe(false);
  });
});

describe("the dev entry's files", () => {
  let share: string;
  const build = resolve(import.meta.dirname, "../build");
  const shared = () => {
    const { icons, mimeFile } = sharedFiles(share);
    return [...icons.map((i) => i.to), mimeFile];
  };
  const put = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };

  beforeEach(() => {
    share = mkdtempSync(join(process.env["TMPDIR"] ?? tmpdir(), "coinleak-entry-"));
  });
  afterEach(() => rmSync(share, { recursive: true, force: true }));

  it("writes every icon and the file type from build/", () => {
    writeSharedFiles(share, build);
    for (const path of shared()) expect(existsSync(path)).toBe(true);
    expect(shared()).toHaveLength(10);
  });

  it("removes an old dev coinleak.desktop only when it runs npm", () => {
    put(entryPath(share, APP_ID), RELEASE);
    expect(removeOldDevEntry(share)).toBe(false);
    expect(readFileSync(entryPath(share, APP_ID), "utf8")).toBe(RELEASE);

    put(entryPath(share, APP_ID), DEV);
    expect(removeOldDevEntry(share)).toBe(true);
    expect(existsSync(entryPath(share, APP_ID))).toBe(false);
    expect(removeOldDevEntry(share)).toBe(false);
  });

  it("uninstalls the dev entry, its icons and file type", () => {
    writeSharedFiles(share, build);
    writeEntry(share, DEV_ID, DEV);
    const removed = removeDevInstall(share);
    expect(removed.sort()).toEqual([entryPath(share, DEV_ID), ...shared()].sort());
    for (const path of removed) expect(existsSync(path)).toBe(false);
    expect(removeDevInstall(share)).toEqual([]);
  });

  it("keeps the icons and file type while an installed app uses them", () => {
    writeSharedFiles(share, build);
    writeEntry(share, DEV_ID, DEV);
    writeEntry(share, APP_ID, RELEASE);
    expect(removeDevInstall(share)).toEqual([entryPath(share, DEV_ID)]);
    expect(existsSync(entryPath(share, APP_ID))).toBe(true);
    for (const path of shared()) expect(existsSync(path)).toBe(true);
  });
});
