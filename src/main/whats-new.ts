// Whether to show "What's new" (spec 69): once, after an update to a version
// that has news. The version last shown is kept in `<userData>/whats-new.json`,
// outside the user's data. Works offline: nothing is asked of GitHub.

import { readFileSync, writeFileSync } from "node:fs";
import { UPDATE_VERSION } from "@shared/types";

export interface WhatsNewDeps {
  path: string;
  /** The version the window has news about. */
  newsVersion: string;
  /** Checked before this run wrote anything. Versions before 0.3.0 left no version, but always a data folder. */
  ranBefore: boolean;
}

export interface WhatsNewService {
  due(): boolean;
  /** The user closed the window: not again for this version. */
  seen(): void;
}

/** Never due: tests and screenshot runs. */
export const NO_NEWS: WhatsNewService = { due: () => false, seen: () => undefined };

export function createWhatsNew(deps: WhatsNewDeps): WhatsNewService {
  const last = readSeen(deps.path);
  let due = last === null ? deps.ranBefore : isOlder(last, deps.newsVersion);
  // Written at once on a new install too, so its next update is known as one.
  const save = () => writeSeen(deps.path, deps.newsVersion);
  if (last === null && !due) save();
  return {
    due: () => due,
    seen: () => {
      if (!due) return;
      due = false;
      save();
    },
  };
}

/** True when version `a` came before `b`, both "1.2.3". */
export function isOlder(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number)) as [number[], number[]];
  const i = x.findIndex((n, at) => n !== y[at]);
  return i !== -1 && (x[i] as number) < (y[i] as number);
}

/** A missing or unreadable file is null. */
function readSeen(path: string): string | null {
  try {
    const seen = (JSON.parse(readFileSync(path, "utf8")) as { seen?: unknown } | null)?.seen;
    return typeof seen === "string" && UPDATE_VERSION.test(seen) ? seen : null;
  } catch {
    return null;
  }
}

function writeSeen(path: string, seen: string): void {
  try {
    writeFileSync(path, JSON.stringify({ seen }), { mode: 0o600 });
  } catch {
    // Shown once more at the next start; not worth an error.
  }
}
