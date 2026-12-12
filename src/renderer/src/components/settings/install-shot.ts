// Screenshot aid (spec 58): `?shot=...` in a dev start route fakes an AppImage
// run, which a dev build never is. Made-up paths only; nothing is written (the
// app refuses to install from a dev build).

import type { InstallState } from "@shared/types";

const ICONS = [16, 24, 32, 48, 64, 128, 256, 512].map((n) => `~/.local/share/icons/hicolor/${n}x${n}/apps/coinleak.png`);

const INSTALLED: Extract<InstallState, { kind: "appImage" }> = {
  kind: "appImage",
  installed: true,
  ask: false,
  remove: {
    app: ["~/Applications/CoinLeak.AppImage"],
    entry: ["~/.local/share/applications/coinleak.desktop"],
    icons: [...ICONS, "~/.local/share/icons/hicolor/scalable/apps/coinleak.svg"],
    fileType: ["~/.local/share/mime/packages/coinleak.xml"],
  },
  dataFolders: ["~/.config/coinleak"],
  fileFolders: ["~/Sync/money", "~/Documents/Finance"],
};

export function shotInstallState(shot: string | null): InstallState | null {
  if (shot === "install") return { ...INSTALLED, installed: false, ask: true };
  if (shot === "install-settings" || shot === "uninstall") return INSTALLED;
  return null;
}
