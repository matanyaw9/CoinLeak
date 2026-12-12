// `npm run desktop:uninstall`: removes what `npm run desktop:install` wrote.
// The icons and file type stay while an installed CoinLeak uses them (spec 58).

import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { removeDevInstall } from "./desktop-entry";

function main(): number {
  if (process.platform !== "linux") {
    console.error("desktop:uninstall is for Linux only.");
    return 1;
  }
  const share = process.env["XDG_DATA_HOME"] || join(homedir(), ".local/share");
  const removed = removeDevInstall(share);
  if (removed.length === 0) {
    console.log("Nothing to remove.");
    return 0;
  }
  for (const [cmd, args] of [
    ["update-mime-database", [join(share, "mime")]],
    ["update-desktop-database", [join(share, "applications")]],
  ] as const) {
    try {
      execFileSync(cmd, [...args], { stdio: "ignore" });
    } catch {
      // Not installed or not needed.
    }
  }
  for (const path of removed) console.log(`Removed ${path}`);
  return 0;
}

process.exitCode = main();
