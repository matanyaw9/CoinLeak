// Picks the Chromium used for syncing: the system's own Chrome or Edge (kept up
// to date by the OS or vendor), else Brave, Vivaldi or Chromium, or
// COINLEAK_CHROME if set.

import { constants } from "node:fs";
import { access, realpath } from "node:fs/promises";
import { posix, win32 } from "node:path";
import { CodedError } from "@shared/errors";

type Env = Readonly<Record<string, string | undefined>>;

/** Install locations to try, best first. Pure, so it is testable per platform. */
export function browserCandidates(platform: NodeJS.Platform, env: Env): string[] {
  if (platform === "win32") {
    const roots = [env["PROGRAMFILES"], env["PROGRAMFILES(X86)"], env["LOCALAPPDATA"]].filter(
      (r): r is string => !!r,
    );
    const at = (...parts: string[]) => roots.map((r) => win32.join(r, ...parts));
    return [
      ...at("Google", "Chrome", "Application", "chrome.exe"),
      ...at("Microsoft", "Edge", "Application", "msedge.exe"),
      // Some people remove Edge; these Chromium browsers work the same way.
      ...at("BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
      ...at("Vivaldi", "Application", "vivaldi.exe"),
      ...at("Chromium", "Application", "chrome.exe"),
    ];
  }
  if (platform === "darwin") {
    const apps = [
      "Google Chrome.app/Contents/MacOS/Google Chrome",
      "Chromium.app/Contents/MacOS/Chromium",
      "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "Brave Browser.app/Contents/MacOS/Brave Browser",
      "Vivaldi.app/Contents/MacOS/Vivaldi",
    ];
    // ~/Applications holds what was installed for this user only.
    const folders = ["/Applications", ...(env["HOME"] ? [posix.join(env["HOME"], "Applications")] : [])];
    return folders.flatMap((folder) => apps.map((app) => posix.join(folder, app)));
  }
  return [
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/opt/google/chrome/chrome",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
    "/usr/bin/microsoft-edge-stable",
    "/usr/bin/microsoft-edge",
    "/opt/microsoft/msedge/msedge",
    "/usr/bin/brave-browser",
    "/usr/bin/brave",
    "/usr/bin/vivaldi-stable",
  ];
}

export interface BrowserProbe {
  isExecutable(path: string): Promise<boolean>;
  /** Resolved real path, used to skip browsers we cannot clean up after. */
  resolve(path: string): Promise<string>;
}

const nodeProbe: BrowserProbe = {
  async isExecutable(path) {
    try {
      await access(path, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  },
  resolve: (path) => realpath(path),
};

/**
 * Snap packages see a private /tmp, so the temporary profile would land
 * somewhere we cannot delete. Never use them.
 */
function isSnap(realPath: string): boolean {
  return realPath.startsWith("/snap/");
}

export async function findBrowser(
  env: Env = process.env,
  platform: NodeJS.Platform = process.platform,
  probe: BrowserProbe = nodeProbe,
): Promise<string> {
  const override = env["COINLEAK_CHROME"];
  if (override) {
    if (await probe.isExecutable(override)) return override;
    throw new CodedError("BROWSER_MISSING");
  }
  for (const candidate of browserCandidates(platform, env)) {
    if (!(await probe.isExecutable(candidate))) continue;
    const real = await probe.resolve(candidate).catch(() => candidate);
    if (!isSnap(real)) return candidate;
  }
  throw new CodedError("BROWSER_MISSING");
}

export const BROWSER_KINDS = ["chrome", "edge", "brave", "vivaldi", "chromium", "other"] as const;
export type BrowserKind = (typeof BROWSER_KINDS)[number];

/** Which browser a path is, as a fixed word for the log (never the path itself). */
export function browserKind(path: string): BrowserKind {
  const p = path.toLowerCase();
  if (p.includes("msedge") || p.includes("microsoft edge") || p.includes("microsoft-edge")) return "edge";
  if (p.includes("brave")) return "brave";
  if (p.includes("vivaldi")) return "vivaldi";
  if (p.includes("chromium")) return "chromium";
  if (p.includes("chrome")) return "chrome";
  return "other";
}
