// The top bar Sync button: opens a small panel with one row per provider the
// user has (money accounts or added), Sync all (spec 63), an "Add a bank or
// card" button, a Splitwise spreadsheet (spec 65), a bank's own file (spec 72), and shows who is syncing, the stage and the time so far while
// syncs run. Whether the panel and the Add picker are open lives in the sync
// context, so other screens can open them.

import { useEffect } from "react";
import { FileSpreadsheet, FileUp, LoaderCircle, Plus, RefreshCw, Users } from "lucide-react";
import type { ProviderId } from "@shared/types";
import { s } from "@/strings";
import { useSync, useSyncElapsed } from "@/lib/sync";
import { formatRelative } from "@/lib/format";
import { useAccounts, useSharedGroups } from "@/lib/hooks";
import { useShot } from "@/lib/shot";
import { useShortcuts } from "@/lib/use-shortcuts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Hint } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AddProviderDialog } from "@/components/accounts/add-provider-dialog";
import { useSharedFile } from "@/components/accounts/shared-file";
import { useImportFile } from "@/components/import/import-host";
import { syncingAccounts, visibleProviders } from "@/components/accounts/provider-groups";
import { cn } from "@/lib/utils";
import { ProviderSyncRow, SyncAll } from "./sync-parts";
import { busyText, runningProviders } from "./sync-runs";

export function SyncButton() {
  const sync = useSync();
  const accounts = useAccounts();
  const running = runningProviders(sync.runs);
  const busy = running.length > 0;
  const shown = visibleProviders(accounts.data, sync.added);
  // Accounts removed from syncing keep their rows but leave this panel (spec 15).
  const syncing = syncingAccounts(accounts.data);
  const shot = useDemoShot(accounts.isSuccess);

  // Its file box and dialog stay up when the panel closes.
  const splitwise = useSharedFile();
  const bankFile = useImportFile();

  useShortcuts({ syncPanel: () => sync.setPanelOpen(true) });

  const openPicker = () => {
    sync.setPanelOpen(false);
    sync.setPickerOpen(true);
  };

  return (
    <>
      <Popover open={sync.panelOpen} onOpenChange={sync.setPanelOpen}>
        <PopoverTrigger
          className={cn(buttonVariants(), "h-9 rounded-xl px-4")}
          title={busy ? (running.length > 1 ? s.syncAll.keepOpen : s.syncLive.keepOpen) : undefined}
        >
          {busy ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}
          {busyText(sync.runs) ?? s.sync.button}
          {running.length === 1 && running[0] && <Elapsed provider={running[0]} />}
        </PopoverTrigger>
        <PopoverContent className="w-96 p-5">
          <p className="font-heading text-lg tracking-tight">{s.sync.title}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{s.sync.intro}</p>
          <SyncAll providers={shown} className="mt-4" />
          <div className="-mx-1 mt-4 max-h-[55vh] space-y-4 overflow-y-auto border-t border-border px-1 pt-4">
            {shown.length === 0 && <p className="text-sm text-muted-foreground">{s.money.nothingBody}</p>}
            {shown.map((p) => (
              <ProviderSyncRow
                key={p}
                provider={p}
                accounts={syncing}
                withTooltip
                showStart
                tooltipOpen={shot === `sync-tip-${p}` ? true : undefined}
              />
            ))}
          </div>
          <Button
            variant={shown.length === 0 ? "default" : "ghost"}
            size="sm"
            className="mt-4 -ms-1"
            onClick={openPicker}
          >
            <Plus className="size-3.5" />
            {s.money.add}
          </Button>
          <SplitwiseRow
            onChoose={() => {
              sync.setPanelOpen(false);
              splitwise.choose();
            }}
          />
          <BankFileRow
            onChoose={() => {
              sync.setPanelOpen(false);
              bankFile.choose();
            }}
          />
        </PopoverContent>
      </Popover>
      {splitwise.parts}
      <AddProviderDialog shown={shown} showWhy={shot === "why"} />
    </>
  );
}

/** Not a sync: a file the user exported. Here because both are for once in a while (spec 65). */
function SplitwiseRow({ onChoose }: { onChoose: () => void }) {
  const last = (useSharedGroups().data ?? []).map((g) => g.importedAt).sort().at(-1);
  return (
    <div className="mt-4 flex items-center gap-3 border-t border-border pt-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
        <Users className="size-4" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{s.shared.title}</p>
        <p className="text-xs text-muted-foreground">{last ? s.shared.lastImport(formatRelative(last)) : s.shared.syncBody}</p>
      </div>
      <Hint label={s.shared.howTo}>
        <Button variant="outline" size="sm" onClick={onChoose}>
          <FileUp />
          {s.shared.importCsv}
        </Button>
      </Hint>
    </div>
  );
}

/** A bank's or card's own file, for when a sync does not work (spec 72). */
function BankFileRow({ onChoose }: { onChoose: () => void }) {
  return (
    <div className="mt-3 flex items-center gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
        <FileSpreadsheet className="size-4" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{s.importFile.rowTitle}</p>
        <p className="text-xs text-muted-foreground">{s.importFile.rowBody}</p>
      </div>
      <Hint label={s.importFile.dropHint}>
        <Button variant="outline" size="sm" onClick={onChoose}>
          <FileUp />
          {s.importFile.button}
        </Button>
      </Hint>
    </div>
  );
}

/** The "0:42" of "Cal: Downloading 0:42" while one sync runs (spec 18). */
function Elapsed({ provider }: { provider: ProviderId }) {
  const elapsed = useSyncElapsed(provider);
  return elapsed && <span className="font-mono text-xs tabular-nums opacity-80">{elapsed}</span>;
}

/**
 * Demo screenshot aid: `?shot=sync-tip-visaCal` opens the panel with that
 * row's tooltip held open; `?shot=add` and `?shot=why` open the Add picker.
 */
function useDemoShot(ready: boolean): string | null {
  const shot = useShot();
  const { setPanelOpen, setPickerOpen } = useSync();
  useEffect(() => {
    if (!shot || !ready) return;
    const id = setTimeout(() => {
      if (shot.startsWith("sync-tip-")) setPanelOpen(true);
      if (shot === "add" || shot === "why") setPickerOpen(true);
    }, 400);
    return () => clearTimeout(id);
    // Once per load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot, ready]);
  return shot;
}
