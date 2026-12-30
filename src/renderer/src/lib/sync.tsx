// Sync state for the whole window: which providers are syncing, each one's
// stage from `sync:progress`, whether the Sync panel and Add picker are open,
// the providers the user added, and toasts when a sync ends. Different
// providers can sync at the same time (spec 63).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ProviderId, SyncMode } from "@shared/types";
import { s } from "@/strings";
import { showFailure } from "@/lib/failure";
import { loadAddedProviders, type AddedStore } from "@/components/sync/added-providers";
import { IDLE, elapsedMs, formatElapsed, ticking } from "@/components/sync/sync-clock";
import { withCancel, withFailure, withProgress, withStart, withoutFailure, withoutRun, type SyncFailures, type SyncRuns } from "@/components/sync/sync-runs";
import { ApiError, call, listen } from "./api";

interface SyncState {
  /** The syncs running now, by provider. */
  runs: SyncRuns;
  /** Why a provider's last sync failed, until it syncs again (spec 71). */
  failures: SyncFailures;
  /** Quick unless `mode` is full (spec 32). */
  start: (provider: ProviderId, mode?: SyncMode) => void;
  /** Starts a quick sync of each one not already syncing, all at once (spec 63). */
  startAll: (providers: readonly ProviderId[]) => void;
  cancel: (provider: ProviderId) => void;
  /** The top bar's Sync panel, so a welcome screen can open it. */
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  /** The Add a bank or card picker. */
  pickerOpen: boolean;
  setPickerOpen: (open: boolean) => void;
  /** Providers the user added that may have no money accounts yet. */
  added: ProviderId[];
  addProvider: (provider: ProviderId) => void;
  removeProvider: (provider: ProviderId) => void;
}

// The added list lives in the database settings (spec 15). Ids only, never
// anything about the accounts themselves.
const addedStore: AddedStore = {
  get: () => call("settings:get", { key: "addedProviders" }),
  set: (list) => call("settings:set", { key: "addedProviders", value: list }).then(() => undefined),
};

function legacyStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function saveAdded(list: ProviderId[]): void {
  addedStore.set(list).catch((e: unknown) => showFailure(e, s.errors.failed.banksList));
}

const SyncContext = createContext<SyncState | null>(null);

export function SyncProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [runs, setRuns] = useState<SyncRuns>({});
  const [failures, setFailures] = useState<SyncFailures>({});
  const [panelOpen, setPanelOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [added, setAdded] = useState<ProviderId[]>([]);
  // Set at once, before the state renders, so a double press starts nothing twice.
  const active = useRef(new Set<ProviderId>());

  useEffect(() => {
    let live = true;
    loadAddedProviders(addedStore, legacyStorage())
      .then((list) => live && setAdded((now) => [...new Set([...list, ...now])]))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    // The cleanup stops listening.
    return listen("sync:progress", (p) => {
      const at = Date.now();
      setRuns((now) => withProgress(now, p, at));
    });
  }, []);

  const start = useCallback(
    (id: ProviderId, mode: SyncMode = "quick") => {
      if (active.current.has(id)) return;
      active.current.add(id);
      const at = Date.now();
      setRuns((now) => withStart(now, id, at));
      setFailures((now) => withoutFailure(now, id));
      const name = s.providers[id].short;
      call("sync:start", { provider: id, mode })
        .then((r) => {
          // Not "up to date": an empty answer can also hide a problem at the bank (spec 64).
          if (r.accounts === 0) return void toast(s.sync.nothingSent(name), { description: s.sync.nothingSentHint });
          const more = r.updatedRows > 0 ? { description: s.sync.updated(r.updatedRows) } : {};
          if (r.newRows > 0) toast.success(s.sync.added(name, r.newRows), more);
          else toast.success(s.sync.upToDate(name), more);
        })
        .catch((e: unknown) => {
          if (e instanceof ApiError && e.code === "LOGIN_CANCELLED") toast(`${name}: ${e.message}`);
          else showFailure(e, s.errors.failed.sync, name);
          const coded = e instanceof ApiError ? e : undefined;
          setFailures((now) => withFailure(now, id, coded?.message ?? s.errors.failed.sync, coded?.code));
        })
        .finally(() => {
          active.current.delete(id);
          setRuns((now) => withoutRun(now, id));
          // A sync can bring accounts, categories and rows: refresh it all.
          void client.invalidateQueries();
        });
    },
    [client],
  );

  const startAll = useCallback(
    (ids: readonly ProviderId[]) => {
      // Asked once first: a file that cannot sync now is one message, not one per bank.
      call("sync:check", undefined)
        .then(() => ids.forEach((id) => start(id)))
        .catch((e: unknown) => showFailure(e, s.errors.failed.sync));
    },
    [start],
  );

  const cancel = useCallback((id: ProviderId) => {
    const at = Date.now();
    setRuns((now) => withCancel(now, id, at));
    void call("sync:cancel", { provider: id }).catch(() => undefined);
  }, []);

  const addProvider = useCallback((id: ProviderId) => {
    setAdded((list) => {
      if (list.includes(id)) return list;
      const next = [...list, id];
      saveAdded(next);
      return next;
    });
  }, []);

  const removeProvider = useCallback((id: ProviderId) => {
    setAdded((list) => {
      const next = list.filter((p) => p !== id);
      saveAdded(next);
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      runs,
      failures,
      start,
      startAll,
      cancel,
      panelOpen,
      setPanelOpen,
      pickerOpen,
      setPickerOpen,
      added,
      addProvider,
      removeProvider,
    }),
    [runs, failures, start, startAll, cancel, panelOpen, pickerOpen, added, addProvider, removeProvider],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncState {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error("useSync outside SyncProvider");
  return ctx;
}

/** "1:23" since this provider's sync started, ticking each second until it stops; null when idle. */
export function useSyncElapsed(provider: ProviderId): string | null {
  const clock = useSync().runs[provider]?.clock ?? IDLE;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking(clock)) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [clock]);
  const ms = elapsedMs(clock, now);
  return ms === null ? null : formatElapsed(ms);
}
