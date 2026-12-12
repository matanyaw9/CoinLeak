// `npm run desktop:install`: puts CoinLeak's icon and a desktop entry for this
// checkout's dev run into ~/.local/share, for the current user only, so GNOME
// on Wayland shows the logo in the dock. With `-- --appimage <file>` the entry
// runs that AppImage instead (spec 53). Nothing outside the home folder.

import { execFileSync } from "node:child_process";
import { accessSync, constants, copyFileSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { APP_ID, ICON_SIZES, appImageEntry, desktopEntry, mimePackage } from "./desktop-entry";

/** The file after `--appimage`, made absolute; null if the option is absent; "" if it has no value. */
function appImageArg(args: string[]): string | null {
  const at = args.indexOf("--appimage");
  if (at < 0) return null;
  const value = args[at + 1];
  return value ? resolve(value) : "";
}

/** Says why this is not a runnable AppImage file, or null when it is. */
function appImageProblem(file: string): string | null {
  try {
    if (!statSync(file).isFile()) return "That path is not a file.";
    accessSync(file, constants.X_OK);
  } catch {
    return "Could not find that file, or it is not executable (try chmod +x on it).";
  }
  return null;
}

function main(): number {
  if (process.platform !== "linux") {
    console.error("desktop:install is for Linux only.");
    return 1;
  }
  const checkout = resolve(import.meta.dirname, "..");
  const appImage = appImageArg(process.argv.slice(2));
  const npmCli = process.env["npm_execpath"];
  if (appImage === "") {
    console.error("Usage: npm run desktop:install -- --appimage /path/to/CoinLeak.AppImage");
    return 1;
  }
  if (appImage !== null) {
    const problem = appImageProblem(appImage);
    if (problem) {
      console.error(problem);
      return 1;
    }
  } else if (!npmCli) {
    console.error("Run this through npm: npm run desktop:install");
    return 1;
  }
  const share = process.env["XDG_DATA_HOME"] || join(homedir(), ".local/share");

  const icons = join(share, "icons/hicolor");
  for (const size of ICON_SIZES) {
    const dir = join(icons, `${size}x${size}/apps`);
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(checkout, `build/icons/${size}x${size}.png`), join(dir, `${APP_ID}.png`));
  }
  const scalable = join(icons, "scalable/apps");
  mkdirSync(scalable, { recursive: true });
  copyFileSync(join(checkout, "build/icon.svg"), join(scalable, `${APP_ID}.svg`));

  const apps = join(share, "applications");
  mkdirSync(apps, { recursive: true });
  const entry = join(apps, `${APP_ID}.desktop`);
  const text = appImage !== null ? appImageEntry(appImage) : desktopEntry({ checkout, node: process.execPath, npmCli: npmCli ?? "" });
  writeFileSync(entry, text, { mode: 0o644 });

  // The .coinleak file type, so a double-click in the file manager opens CoinLeak (spec 56).
  const mime = join(share, "mime");
  mkdirSync(join(mime, "packages"), { recursive: true });
  writeFileSync(join(mime, "packages", `${APP_ID}.xml`), mimePackage(), { mode: 0o644 });

  // Best effort: refresh the caches so the shell picks the icon and the file type up at once.
  for (const [cmd, args] of [
    ["update-mime-database", [mime]],
    ["update-desktop-database", [apps]],
    ["gtk-update-icon-cache", ["-f", "-t", icons]],
  ] as const) {
    try {
      execFileSync(cmd, [...args], { stdio: "ignore" });
    } catch {
      // Not installed or not needed: GNOME rescans on its own.
    }
  }

  console.log(`Wrote ${entry}`);
  console.log(`Wrote the icons under ${icons}`);
  console.log(
    appImage !== null
      ? "Start CoinLeak from the app grid: the dock shows its logo."
      : "Start CoinLeak from the app grid, or run `npm run dev`: the dock shows its logo.",
  );
  return 0;
}

process.exitCode = main();
