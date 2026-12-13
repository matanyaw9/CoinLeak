// The Mac menu and the double-clicked file (spec 60).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MenuItemConstructorOptions } from "electron";
import { describe, expect, it, vi } from "vitest";
import { createHandlers } from "./handlers";
import { MAC_INSTALL_COMMAND, coinleakFile, macMenu } from "./mac";

// The handlers load Electron; none of it runs here.
vi.mock("electron", () => ({ app: {}, BrowserWindow: {}, clipboard: {}, dialog: {}, shell: {} }));

/** Every role in the menu, submenus included. */
function roles(items: MenuItemConstructorOptions[]): string[] {
  return items.flatMap((item) => [
    ...(item.role ? [item.role] : []),
    ...(Array.isArray(item.submenu) ? roles(item.submenu) : []),
  ]);
}

describe("the Mac menu", () => {
  it("has the edit keys, so copy and paste work in every field", () => {
    expect(roles(macMenu())).toEqual(expect.arrayContaining(["undo", "redo", "cut", "copy", "paste", "selectAll"]));
  });

  it("has Hide, Quit and the window menu", () => {
    expect(roles(macMenu())).toEqual(expect.arrayContaining(["about", "hide", "quit", "windowMenu"]));
  });

  it("has no View menu, Reload or developer tools", () => {
    for (const role of ["viewMenu", "reload", "forceReload", "toggleDevTools"]) {
      expect(roles(macMenu())).not.toContain(role);
    }
  });
});

describe("a double-clicked file", () => {
  it("opens a CoinLeak file, whatever the case of its ending", () => {
    expect(coinleakFile("/Users/me/money.coinleak")).toBe("/Users/me/money.coinleak");
    expect(coinleakFile("/Users/me/MONEY.COINLEAK")).toBe("/Users/me/MONEY.COINLEAK");
  });

  it("ignores every other file", () => {
    expect(coinleakFile("/Users/me/money.db")).toBeNull();
    expect(coinleakFile("/Users/me/money.coinleak.zip")).toBeNull();
    expect(coinleakFile("/Users/me/coinleak")).toBeNull();
    expect(coinleakFile(".")).toBeNull();
  });
});

describe("the install command", () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, path), "utf8");

  it("is what Copy puts on the clipboard", async () => {
    const writeClipboard = vi.fn();
    const handlers = createHandlers({
      version: "0.2.0",
      dataDir: "/nowhere",
      dev: false,
      sync: {} as never,
      documents: {} as never,
      reloadWindow: () => undefined,
      clearWindowStorage: () => Promise.resolve(),
      writeClipboard,
    });
    expect(await handlers["app:copyInstallCommand"](undefined)).toBeNull();
    expect(writeClipboard.mock.calls).toEqual([[MAC_INSTALL_COMMAND]]);
  });

  it("is the one the About card shows and the README gives", () => {
    expect(read("../renderer/src/strings.ts")).toContain(`"${MAC_INSTALL_COMMAND}"`);
    expect(read("../../README.md")).toContain(MAC_INSTALL_COMMAND);
  });
});
