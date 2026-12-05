// The Linux desktop entry as text, for a dev checkout or for an AppImage. GNOME
// on Wayland matches a window to its entry by app id: Electron uses the package
// `name` ("coinleak"), so the file is coinleak.desktop with the same WM class.

export const APP_ID = "coinleak";
export const ICON_SIZES = [16, 24, 32, 48, 64, 128, 256, 512] as const;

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
    `Exec=${exec}`,
    ...(path === null ? [] : [`Path=${path}`]),
    `Icon=${APP_ID}`,
    `StartupWMClass=${APP_ID}`,
    "Terminal=false",
    "Categories=Office;Finance;",
    "",
  ].join("\n");
}

export function desktopEntry({ checkout, node, npmCli }: EntryPaths): string {
  return entryLines("CoinLeak (dev)", [node, npmCli, "run", "dev"].map(quoteArg).join(" "), checkout);
}

/** The entry for an AppImage file (spec 53): runs that file, no working folder. */
export function appImageEntry(appImagePath: string): string {
  return entryLines("CoinLeak", quoteArg(appImagePath), null);
}
