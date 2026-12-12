// Screenshot aid (spec 56): `?shot=...` in a dev start route fakes a file
// state that a headless run cannot reach by clicking. Made-up names only.

import type { FileState, OldProfile, OpenFile, RecentFile } from "@shared/types";

const RECENT: RecentFile[] = [
  { name: "Home money", folder: "/home/dana/Sync/money", missing: false },
  { name: "Studio", folder: "/home/dana/Documents/Finance", missing: false },
  { name: "Trip to Rome", folder: "/media/dana/USB", missing: true },
];
const OPEN: OpenFile = { name: "Home money", demo: false, save: "saved", conflict: false };
const OLD: OldProfile[] = [
  { id: "me", name: "Me", transactions: 1284 },
  { id: "studio", name: "Studio", transactions: 212 },
];

export function shotState(state: FileState, shot: string | null): FileState {
  if (shot === "start") return { open: null, recent: RECENT, oldProfiles: [], notices: [] };
  if (shot === "old-data") return { open: null, recent: [], oldProfiles: OLD, notices: [] };
  if (shot === "old-menu") return { ...state, open: OPEN, oldProfiles: OLD };
  if (shot === "file-menu") return { ...state, open: OPEN };
  if (shot === "conflict") return { ...state, open: { ...OPEN, save: "unsaved", conflict: true } };
  if (shot === "recent") return { ...state, open: OPEN, recent: RECENT };
  return state;
}
