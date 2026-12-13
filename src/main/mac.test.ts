// The Mac menu and the double-clicked file (spec 60).

import type { MenuItemConstructorOptions } from "electron";
import { describe, expect, it } from "vitest";
import { coinleakFile, macMenu } from "./mac";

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
