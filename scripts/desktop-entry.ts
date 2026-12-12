// The Linux desktop entry as text, for a dev checkout or for an AppImage. GNOME
// on Wayland matches a window to its entry by app id: Electron uses the package
// `name` ("coinleak"), so the file is coinleak.desktop with the same WM class.

export const APP_ID = "coinleak";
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

function entryLines(name: string, exec: string, path: string | null): string {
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
    `StartupWMClass=${APP_ID}`,
    "Terminal=false",
    "Categories=Office;Finance;",
    "",
  ].join("\n");
}

export function desktopEntry({ checkout, node, npmCli }: EntryPaths): string {
  // The two "--" hand what follows to the app, not to npm or electron-vite.
  return entryLines("CoinLeak (dev)", [node, npmCli, "run", "dev", "--", "--"].map(quoteArg).join(" "), checkout);
}

/** The entry for an AppImage file (spec 53): runs that file, no working folder. */
export function appImageEntry(appImagePath: string): string {
  return entryLines("CoinLeak", quoteArg(appImagePath), null);
}

/** The shared-mime-info package that names `*.coinleak` files; goes in mime/packages. */
export function mimePackage(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">',
    `  <mime-type type="${MIME_TYPE}">`,
    "    <comment>CoinLeak file</comment>",
    '    <glob pattern="*.coinleak"/>',
    "  </mime-type>",
    "</mime-info>",
    "",
  ].join("\n");
}
