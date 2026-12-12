import { describe, expect, it } from "vitest";
import { appImageEntry, desktopEntry, mimePackage, quoteArg } from "./desktop-entry";

describe("desktopEntry", () => {
  it("runs this checkout's dev build and matches the window by app id", () => {
    const text = desktopEntry({ checkout: "/home/u/CoinLeak", node: "/usr/bin/node", npmCli: "/usr/lib/npm/bin/npm-cli.js" });
    expect(text).toContain('Exec="/usr/bin/node" "/usr/lib/npm/bin/npm-cli.js" "run" "dev" "--" "--" %f\n');
    expect(text).toContain("Path=/home/u/CoinLeak\n");
    expect(text).toContain("Icon=coinleak\n");
    expect(text).toContain("StartupWMClass=coinleak\n");
    expect(text.startsWith("[Desktop Entry]\n")).toBe(true);
  });

  it("spec 53: an AppImage entry runs that file, with the same icon and window class", () => {
    const text = appImageEntry("/home/u/My Apps/CoinLeak.AppImage");
    expect(text).toContain('Exec="/home/u/My Apps/CoinLeak.AppImage" %f\n');
    expect(text).toContain("Name=CoinLeak\n");
    expect(text).toContain("Icon=coinleak\n");
    expect(text).toContain("StartupWMClass=coinleak\n");
    expect(text).not.toContain("Path=");
    expect(text).not.toContain("npm");
    expect(text.startsWith("[Desktop Entry]\n")).toBe(true);
  });

  it("spec 53: an AppImage path with quotes or a dollar sign stays one quoted argument", () => {
    expect(appImageEntry('/a/"b"/$c.AppImage')).toContain('Exec="/a/\\"b\\"/\\$c.AppImage" %f\n');
  });

  it("spec 56: opens .coinleak files", () => {
    expect(appImageEntry("/a.AppImage")).toContain("MimeType=application/x-coinleak;\n");
    expect(mimePackage()).toContain('<mime-type type="application/x-coinleak">');
    expect(mimePackage()).toContain('<glob pattern="*.coinleak"/>');
  });

  it("quotes Exec arguments safely", () => {
    expect(quoteArg('a "b" $c `d` \\e')).toBe('"a \\"b\\" \\$c \\`d\\` \\\\e"');
  });
});
