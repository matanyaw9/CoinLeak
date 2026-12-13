// Choosing the sync browser, with the file system faked.

import { describe, expect, it } from "vitest";
import { CodedError } from "@shared/errors";
import { browserCandidates, browserKind, findBrowser, type BrowserProbe } from "./find-browser";

function probe(existing: Record<string, string>): BrowserProbe {
  return {
    isExecutable: async (p) => p in existing,
    resolve: async (p) => existing[p] ?? p,
  };
}

describe("browserCandidates", () => {
  it("prefers Chrome, then Edge, on Windows", () => {
    const list = browserCandidates("win32", {
      PROGRAMFILES: "C:\\Program Files",
      "PROGRAMFILES(X86)": "C:\\Program Files (x86)",
      LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
    });
    expect(list[0]).toBe("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
    expect(list).toContain("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe");
    expect(list.findIndex((p) => p.endsWith("msedge.exe"))).toBeGreaterThan(
      list.findLastIndex((p) => p.includes("\\Google\\Chrome\\")),
    );
  });

  it("looks in the user's own Applications folder after /Applications on a Mac", () => {
    const list = browserCandidates("darwin", { HOME: "/Users/me" });
    const own = list.filter((p) => p.startsWith("/Users/me/Applications/"));
    expect(own).toContain("/Users/me/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
    expect(own).toHaveLength(list.length / 2);
    expect(list.findIndex((p) => p.startsWith("/Users/me/"))).toBeGreaterThan(list.findLastIndex((p) => p.startsWith("/Applications/")));
  });

  it("lists only /Applications on a Mac when HOME is not set", () => {
    expect(browserCandidates("darwin", {}).every((p) => p.startsWith("/Applications/"))).toBe(true);
  });

  it("lists Chrome, Chromium and Edge on Linux", () => {
    const list = browserCandidates("linux", {});
    expect(list).toContain("/usr/bin/google-chrome-stable");
    expect(list).toContain("/usr/bin/chromium-browser");
    expect(list).toContain("/usr/bin/microsoft-edge-stable");
  });
});

describe("findBrowser", () => {
  it("uses COINLEAK_CHROME when set", async () => {
    const path = await findBrowser({ COINLEAK_CHROME: "/opt/cft/chrome" }, "linux", probe({ "/opt/cft/chrome": "/opt/cft/chrome" }));
    expect(path).toBe("/opt/cft/chrome");
  });

  it("fails with BROWSER_MISSING when COINLEAK_CHROME points nowhere, without falling back", async () => {
    const err = await findBrowser(
      { COINLEAK_CHROME: "/nope" },
      "linux",
      probe({ "/usr/bin/chromium": "/usr/bin/chromium" }),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CodedError);
    expect((err as CodedError).code).toBe("BROWSER_MISSING");
  });

  it("picks the first installed system browser", async () => {
    const path = await findBrowser({}, "linux", probe({ "/usr/bin/chromium-browser": "/usr/lib64/chromium-browser/chromium-browser" }));
    expect(path).toBe("/usr/bin/chromium-browser");
  });

  it("skips snap browsers, whose private /tmp would keep the profile", async () => {
    const path = await findBrowser(
      {},
      "linux",
      probe({ "/usr/bin/chromium": "/snap/bin/chromium", "/usr/bin/microsoft-edge": "/opt/microsoft/msedge/msedge" }),
    );
    expect(path).toBe("/usr/bin/microsoft-edge");
  });

  it("fails with BROWSER_MISSING when nothing is installed", async () => {
    await expect(findBrowser({}, "linux", probe({}))).rejects.toMatchObject({ code: "BROWSER_MISSING" });
  });
});

describe("without Chrome or Edge (a user report, 2026-12-05)", () => {
  const env = { PROGRAMFILES: "C:\\Program Files", LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" };

  it("uses Brave, Vivaldi or Chromium on Windows", async () => {
    const brave = "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe";
    expect(await findBrowser(env, "win32", probe({ [brave]: brave }))).toBe(brave);
    const vivaldi = "C:\\Users\\me\\AppData\\Local\\Vivaldi\\Application\\vivaldi.exe";
    expect(await findBrowser(env, "win32", probe({ [vivaldi]: vivaldi }))).toBe(vivaldi);
  });

  it("still prefers Edge over the others", async () => {
    const edge = "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe";
    const brave = "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe";
    expect(await findBrowser(env, "win32", probe({ [edge]: edge, [brave]: brave }))).toBe(edge);
  });
});

describe("browserKind", () => {
  it("names the browser with a fixed word, never the path", () => {
    expect(browserKind("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe")).toBe("chrome");
    expect(browserKind("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe")).toBe("edge");
    expect(browserKind("C:\\Users\\me\\AppData\\Local\\Chromium\\Application\\chrome.exe")).toBe("chromium");
    expect(browserKind("/usr/bin/brave-browser")).toBe("brave");
    expect(browserKind("/usr/bin/microsoft-edge-stable")).toBe("edge");
    expect(browserKind("/opt/custom/browser")).toBe("other");
  });
});
