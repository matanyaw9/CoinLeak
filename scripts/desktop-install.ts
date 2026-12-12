// `npm run desktop:install`: puts CoinLeak's icon and a "CoinLeak (dev)" entry
// for this checkout's dev run into ~/.local/share, for the current user only,
// so GNOME on Wayland shows the logo in the dock. The installed AppImage writes
// its own entry (spec 58). Nothing outside the home folder.

import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DEV_ID, desktopEntry, entryPath, removeOldDevEntry, writeEntry, writeSharedFiles } from "./desktop-entry";

function main(): number {
  if (process.platform !== "linux") {
    console.error("desktop:install is for Linux only.");
    return 1;
  }
  const checkout = resolve(import.meta.dirname, "..");
  const npmCli = process.env["npm_execpath"];
  if (!npmCli) {
    console.error("Run this through npm: npm run desktop:install");
    return 1;
  }
  const share = process.env["XDG_DATA_HOME"] || join(homedir(), ".local/share");

  if (removeOldDevEntry(share)) console.log("Removed the old dev entry coinleak.desktop");
  writeSharedFiles(share, join(checkout, "build"));
  writeEntry(share, DEV_ID, desktopEntry({ checkout, node: process.execPath, npmCli }));

  // Best effort: refresh the caches so the shell picks the icon and the file type up at once.
  for (const [cmd, args] of [
    ["update-mime-database", [join(share, "mime")]],
    ["update-desktop-database", [join(share, "applications")]],
    ["gtk-update-icon-cache", ["-f", "-t", join(share, "icons/hicolor")]],
  ] as const) {
    try {
      execFileSync(cmd, [...args], { stdio: "ignore" });
    } catch {
      // Not installed or not needed: GNOME rescans on its own.
    }
  }

  console.log(`Wrote ${entryPath(share, DEV_ID)}`);
  console.log(`Wrote the icons under ${join(share, "icons/hicolor")}`);
  console.log('Start "CoinLeak (dev)" from the app grid, or run `npm run dev`: the dock shows its logo.');
  return 0;
}

process.exitCode = main();
