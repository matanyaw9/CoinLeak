// The Linux desktop entry, icons and file type, for a dev checkout or for the
// installed AppImage (spec 58). The dev checkout has its own name, so both sit
// side by side. GNOME matches a window to its entry by app id: "coinleak" for
// the installed app, "coinleak-dev" for a dev run (src/main/index.ts).

import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const APP_ID = "coinleak";
export const DEV_ID = "coinleak-dev";
export const ICON_SIZES = [16, 24, 32, 48, 64, 128, 256, 512] as const;
/** Spec 56: the type of a `.coinleak` file, so a double-click opens it. */
export const MIME_TYPE = "application/x-coinleak";

export interface EntryPaths {
  /** This checkout, where `npm run dev` runs. */
  checkout: string;
  /** Absolute path of the node binary. */
  node: string;
  /** Absolute path of npm's CLI script. */
  npmCli: string;
}

/** Desktop entry Exec arguments are double-quoted with \, ", ` and $ escaped. */
export function quoteArg(arg: string): string {
  return `"${arg.replace(/[\\"`$]/g, (c) => `\\${c}`)}"`;
}

function entryLines(name: string, exec: string, path: string | null, windowClass: string): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    `Name=${name}`,
    "Comment=Local-only personal finance for Israeli banks and cards",
    // %f: the file double-clicked, when there is one.
    `Exec=${exec} %f`,
    `MimeType=${MIME_TYPE};`,
    ...(path === null ? [] : [`Path=${path}`]),
    `Icon=${APP_ID}`,
    `StartupWMClass=${windowClass}`,
    "Terminal=false",
    "Categories=Office;Finance;",
    "",
  ].join("\n");
}

export function desktopEntry({ checkout, node, npmCli }: EntryPaths): string {
  // The two "--" hand what follows to the app, not to npm or electron-vite.
  return entryLines("CoinLeak (dev)", [node, npmCli, "run", "dev", "--", "--"].map(quoteArg).join(" "), checkout, DEV_ID);
}

/** The entry for an AppImage file (spec 53): runs that file, no working folder. */
export function appImageEntry(appImagePath: string): string {
  return entryLines("CoinLeak", quoteArg(appImagePath), null, APP_ID);
}

/** The shared-mime-info package that names `*.coinleak` files; goes in mime/packages. */
export function mimePackage(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">',
    `  <mime-type type="${MIME_TYPE}">`,
    "    <comment>CoinLeak file</comment>",
    '    <glob pattern="*.coinleak"/>',
    // The file manager shows CoinLeak's logo on the files (owner, 2026-12-13).
    `    <icon name="${APP_ID}"/>`,
    "  </mime-type>",
    "</mime-info>",
    "",
  ].join("\n");
}

// ---- the files ----

/** Where the entries go under the data folder `share` (XDG_DATA_HOME). */
export function entryPath(share: string, id: typeof APP_ID | typeof DEV_ID): string {
  return join(share, "applications", `${id}.desktop`);
}

/**
 * The icons and the file type package, which the installed app and the dev
 * entry share. `from` is relative to `build/`.
 */
export function sharedFiles(share: string): { icons: { from: string; to: string }[]; mimeFile: string } {
  const hicolor = join(share, "icons/hicolor");
  return {
    icons: [
      ...ICON_SIZES.map((n) => ({ from: `icons/${n}x${n}.png`, to: join(hicolor, `${n}x${n}/apps/${APP_ID}.png`) })),
      { from: "icon.svg", to: join(hicolor, `scalable/apps/${APP_ID}.svg`) },
    ],
    mimeFile: join(share, "mime/packages", `${APP_ID}.xml`),
  };
}

function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, { mode: 0o644 });
}

/** Copies the icons from `buildDir` and writes the file type package. */
export function writeSharedFiles(share: string, buildDir: string): void {
  const { icons, mimeFile } = sharedFiles(share);
  for (const icon of icons) {
    mkdirSync(dirname(icon.to), { recursive: true });
    copyFileSync(join(buildDir, icon.from), icon.to);
  }
  writeText(mimeFile, mimePackage());
}

export function writeEntry(share: string, id: typeof APP_ID | typeof DEV_ID, text: string): void {
  writeText(entryPath(share, id), text);
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** True when the entry's Exec runs npm, as only a checkout's entry does. */
export function runsNpm(entry: string): boolean {
  return /^Exec=(.*[\s"/])?npm(-cli\.js)?"?(\s|$)/m.test(entry);
}

/** Before spec 58 the dev entry was `coinleak.desktop`: removes such a one. The installed app's entry stays. */
export function removeOldDevEntry(share: string): boolean {
  const path = entryPath(share, APP_ID);
  const text = readText(path);
  if (text === null || !runsNpm(text)) return false;
  rmSync(path);
  return true;
}

/**
 * `npm run desktop:uninstall`: the dev entry, and the icons and file type when
 * no installed app uses them. Returns what was removed.
 */
export function removeDevInstall(share: string): string[] {
  const removed: string[] = [];
  const remove = (path: string) => {
    if (readText(path) === null) return;
    rmSync(path);
    removed.push(path);
  };
  if (removeOldDevEntry(share)) removed.push(entryPath(share, APP_ID));
  remove(entryPath(share, DEV_ID));
  if (readText(entryPath(share, APP_ID)) === null) {
    const { icons, mimeFile } = sharedFiles(share);
    for (const icon of icons) remove(icon.to);
    remove(mimeFile);
  }
  return removed;
}
