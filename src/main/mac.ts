// The Mac only parts (spec 60): the menu bar, and which files a double-click may
// open. No Electron values here, so it is tested on any machine.

import type { MenuItemConstructorOptions } from "electron";

/**
 * A Mac has no Cmd+C or Cmd+V without an Edit menu. There is no View menu: it
 * holds Reload and the developer tools. The labels name CoinLeak, because the
 * roles alone would use the package's lowercase name.
 */
export function macMenu(): MenuItemConstructorOptions[] {
  return [
    {
      label: "CoinLeak",
      submenu: [
        { role: "about", label: "About CoinLeak" },
        { type: "separator" },
        { role: "hide", label: "Hide CoinLeak" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit", label: "Quit CoinLeak" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    { role: "windowMenu" },
  ];
}

/** What "Copy" on the About card puts on the clipboard. The card shows the same line (mac.test.ts). */
export const MAC_INSTALL_COMMAND = "curl -fsSL https://raw.githubusercontent.com/matanyaw9/CoinLeak/main/scripts/install-mac.sh | bash";

/** The file a Mac asked CoinLeak to open, or null for anything but a CoinLeak file. */
export function coinleakFile(path: string): string | null {
  return path.toLowerCase().endsWith(".coinleak") ? path : null;
}
