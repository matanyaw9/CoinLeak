// Connects each channel to the module that answers it. Thin by design:
// all logic lives in core (ledger), the sync service and documents.ts.
// Every ledger call reads the open file's database through `getDb()`.

import { clipboard } from "electron";
import { arch, platform, release } from "node:os";
import { basename } from "node:path";
import type { Db } from "@core/db";
import {
  createCategory,
  deleteCategory,
  deleteForGood,
  deleteGoneRows,
  emptyTrash,
  listAccounts,
  listCategories,
  listTransactionsWithDays,
  restoreExclusions,
  restoreTransactions,
  setAccountsSyncing,
  setCardMode,
  setInternalByUser,
  trashTransactions,
  updateCategory,
  updateTransactions,
} from "@core/ledger";
import { groupFlow, monthlyNetWithAverage, periodCurves, periodCurveSum, periodFlow, periodSummary, periodTrendWithAverage, thisMonth } from "@core/ledger";
import { addManualTransaction, editManualTransaction, getCashWallet } from "@core/ledger";
import { balanceChecks, restoreInternal, setCardBillByUser } from "@core/ledger";
import { budgetPlan, budgetStatus, israelToday, setBudget, setBudgetTotal } from "@core/ledger";
import {
  addKnownPlace,
  addStarters,
  applyAllRules,
  deleteRule,
  knownPlaces,
  listRules,
  previewRule,
  reorderRules,
  restoreRule,
  saveRule,
  starterPreview,
  suggestRule,
  updateRule,
} from "@core/rules";
import {
  importBankFile,
  importShared,
  listSharedGroups,
  matchShared,
  previewBankFile,
  previewSharedImport,
  readBankFile,
  readSharedFile,
  removeSharedGroup,
  restoreSharedMatches,
  setSharedRate,
  setSharedTracked,
  settleUps,
  undoBankImport,
  unmatchShared,
} from "@core/import";
import { getSetting, setSetting } from "@core/settings";
import { CodedError } from "@shared/errors";
import type { DevBuild } from "@shared/types";
import type { Channel } from "@shared/ipc";
import { NEW_FILE_NAME, electronDialogs, fileHandlers, refuseDataFolder, type FileDialogs } from "./backup";
import type { Documents } from "./documents";
import { rememberSaved, showSaved } from "./saved-file";
import { openAppLink } from "./links";
import { logEvent } from "./log";
import { MAC_INSTALL_COMMAND } from "./mac";
import type { Handlers } from "./ipc";
import { fileName } from "./profiles";
import { diagHandlers, type DiagDeps } from "./report";
import { electronRelay, type Relay } from "./report-relay";
import { syncRanges } from "./sync-range";
import type { SyncService } from "./sync-service";
import { createUpdates, type UpdatesService } from "./updates";
import { NO_NEWS, type WhatsNewService } from "./whats-new";
import type { Installer } from "./install";

export interface HandlerDeps {
  version: string;
  dataDir: string;
  dev: boolean;
  /** Built by the release workflow (no "dev" mark). */
  releaseBuild?: boolean;
  /** What a non-release build was made from; null in releases. */
  build?: DevBuild | null;
  sync: SyncService;
  /** The open CoinLeak file and the recent ones (spec 56). */
  documents: Documents;
  reloadWindow(): void;
  /** Clears what the window stored in Electron's own storage (local storage, caches). */
  clearWindowStorage(): Promise<void>;
  now?: () => Date;
  /** Spec 39: the native save and open dialogs; Electron's unless a test passes fakes. */
  dialogs?: FileDialogs;
  /** Shows a saved file in the file manager; Electron's unless a test passes a fake. */
  revealFile?: (path: string) => void;
  /** F27, F28: opens a page in the browser; Electron's unless a test passes a fake. */
  openExternal?: (url: string) => Promise<void>;
  /** Spec 51: the updater; one that is never supported unless main passes the real one. */
  updates?: UpdatesService;
  /** Spec 69: What's new after an update; nothing to show unless main passes the real one. */
  whatsNew?: WhatsNewService;
  /** Spec 58: install and uninstall; one with nothing to offer unless main passes the real one. */
  installer?: Installer;
  /** Spec 47: the clipboard and the system facts; the real ones unless a test passes fakes. */
  writeClipboard?: (text: string) => void | Promise<void>;
  system?: DiagDeps["system"];
  /** Spec 71: where a report is sent; the build's relay unless a test passes a fake. */
  relay?: Relay;
}

export function createHandlers(deps: HandlerDeps): Handlers {
  const { version, dataDir, dev, sync, documents, releaseBuild = false, build = null, whatsNew = NO_NEWS } = deps;
  const getDb = (): Db => documents.getDb();
  const now = deps.now ?? (() => new Date());
  const dialogs = deps.dialogs ?? electronDialogs;
  const writeClipboard = deps.writeClipboard ?? ((text: string) => clipboard.writeText(text));
  function checkCanSync(): void {
    // The demo holds made-up data and never talks to a bank.
    if (documents.isDemo()) throw new CodedError("BAD_REQUEST");
    // No sync on a file that waits for a choice (spec 56), found out here if not before.
    const reloaded = documents.check();
    if (documents.hasConflict()) throw new CodedError("FILE_CONFLICT");
    // The window is reloading with the other computer's version: the user presses Sync again on that.
    if (reloaded) throw new CodedError("FILE_UPDATED");
  }

  return {
    // spec 56: CoinLeak files, and CSV export
    ...fileHandlers({
      dataDir,
      dialogs,
      documents,
      isSyncing: () => sync.isRunning(),
      now,
      revealFile: deps.revealFile,
    }),
    // spec 57: data from before, saved where the user chooses.
    "file:saveOldProfile": async (args) => {
      const profile = documents.state().oldProfiles.find((p) => p.id === args?.id);
      if (!profile) throw new CodedError("BAD_REQUEST");
      // Before the dialog: not ask for a place and then refuse.
      if (sync.isRunning()) throw new CodedError("SYNC_IN_PROGRESS");
      // The first, default profile was named "Me": it gets the new-file name instead (owner, 2026-12-13).
      const offered = profile.name === "Me" ? NEW_FILE_NAME : `${fileName(profile.name)}.coinleak`;
      const path = await dialogs.save("file", offered, "Save your data as a CoinLeak file");
      if (!path) return null;
      refuseDataFolder(dataDir, path);
      const { transactions } = documents.saveOldProfile(profile.id, path);
      rememberSaved(path);
      return { fileName: basename(path), transactions };
    },
    // spec 23: everything in the data folder; the files elsewhere stay.
    "data:wipeAll": async () => {
      documents.deleteAll();
      try {
        await deps.clearWindowStorage();
      } catch {
        throw new CodedError("DATABASE");
      }
      deps.reloadWindow();
      return null;
    },
    // spec 51: in-app updates
    ...updateHandlers(deps.updates ?? unsupportedUpdates()),
    // spec 69: What's new after an update
    "news:due": () => whatsNew.due(),
    "news:seen": () => {
      whatsNew.seen();
      return null;
    },
    // spec 58: install and uninstall
    ...installHandlers(deps.installer ?? NO_INSTALLER),
    "app:info": () => ({ version, dataDir, dev, release: releaseBuild, build }),
    // Show a saved backup, CSV or report in the file manager.
    "files:showSaved": () => showSaved(deps.revealFile),
    // spec 47: the troubleshooting report and window failures
    ...diagHandlers({
      version,
      dataDir,
      getDb,
      files: () => ({
        open: documents.path() ? "file" : documents.isDemo() ? "demo" : "none",
        recent: documents.state().recent.length,
      }),
      dialogs: deps.dialogs ?? electronDialogs,
      now,
      writeClipboard,
      system: deps.system ?? runningSystem,
      relay: deps.relay ?? electronRelay(),
    }),
    "app:openLink": (args) => openAppLink(args?.link, deps.openExternal),
    // spec 60: the fixed command only. Awaited, so a clipboard that refuses reaches the window.
    "app:copyInstallCommand": async () => {
      await writeClipboard(MAC_INSTALL_COMMAND);
      return null;
    },
    "accounts:list": () => listAccounts(getDb()),
    "accounts:setCardMode": ({ accountId, mode }) => {
      setCardMode(getDb(), accountId, mode);
      return null;
    },
    "categories:list": () => listCategories(getDb()),
    "transactions:list": (filter) => listTransactionsWithDays(getDb(), filter ?? {}),
    "transactions:update": ({ ids, patch }) => updateTransactions(getDb(), ids, patch),
    "transactions:restoreExclusions": ({ states }) => restoreExclusions(getDb(), states),
    "transactions:setInternal": ({ ids, internal }) => setInternalByUser(getDb(), ids, internal),
    "transactions:setCardBill": ({ id, accountId }) => setCardBillByUser(getDb(), id, accountId),
    "transactions:restoreInternal": ({ states }) => restoreInternal(getDb(), states),
    "transactions:deleteGone": ({ ids }) => ({ deleted: deleteGoneRows(getDb(), ids) }),
    "transactions:trash": ({ ids }) => trashTransactions(getDb(), ids),
    "transactions:restore": ({ ids }) => restoreTransactions(getDb(), ids),
    "transactions:emptyTrash": () => emptyTrash(getDb()),
    "transactions:deleteForGood": ({ ids }) => deleteForGood(getDb(), ids),
    "summary:period": (range) => periodSummary(getDb(), range),
    "summary:periodFlow": (range) => periodFlow(getDb(), range),
    "summary:groupFlow": (args) => groupFlow(getDb(), args),
    "summary:periodTrend": (args) => periodTrendWithAverage(getDb(), args),
    "summary:periodCurves": (args) => periodCurves(getDb(), args),
    "summary:periodCurveSum": (args) => periodCurveSum(getDb(), args),
    "summary:thisMonth": () => thisMonth(getDb()),
    "summary:monthlyNet": (range) => monthlyNetWithAverage(getDb(), range, { now: now() }),
    "sync:start": async ({ provider, mode }) => {
      checkCanSync();
      try {
        return await sync.start(provider, mode);
      } finally {
        // A sync is saved back once, when it ends.
        documents.flush();
      }
    },
    "sync:check": () => {
      checkCanSync();
      return null;
    },
    "sync:cancel": ({ provider }) => {
      sync.cancel(provider);
      return null;
    },
    "rules:list": () => listRules(getDb()),
    "rules:update": ({ id, rule }) => updateRule(getDb(), id, rule),
    "rules:delete": ({ id }) => deleteRule(getDb(), id),
    "rules:restore": (deleted) => {
      restoreRule(getDb(), deleted);
      return null;
    },
    "rules:reorder": ({ ids }) => {
      reorderRules(getDb(), ids);
      return null;
    },
    "rules:preview": (rule) => previewRule(getDb(), rule),
    "rules:suggest": ({ ids }) => suggestRule(getDb(), ids),
    "categories:create": (input) => createCategory(getDb(), input),
    "categories:update": ({ id, patch }) => updateCategory(getDb(), id, patch),
    "categories:delete": ({ id, moveTo }) => deleteCategory(getDb(), id, moveTo),
    "budgets:status": ({ month }) => budgetStatus(getDb(), { month, today: israelToday(now()) }),
    "budgets:set": ({ categoryId, monthlyBudget, raiseParents }) => setBudget(getDb(), categoryId, monthlyBudget, { raiseParents }),
    "budgets:plan": ({ month }) => budgetPlan(getDb(), { month, today: israelToday(now()) }),
    "budgets:setTotal": ({ total }) => setBudgetTotal(getDb(), total),
    // spec 33: paid back for a purchase
    "accounts:setSyncing": ({ ids, enabled }) => setAccountsSyncing(getDb(), ids, enabled),
    "settings:get": ({ key }) => getSetting(getDb(), key),
    "settings:set": (entry) => {
      // The total has its own rules (under_split); only budgets:setTotal writes it.
      if (entry.key === "budgetTotal") throw new CodedError("BAD_REQUEST");
      setSetting(getDb(), entry);
      return null;
    },
    "rules:save": (args) => saveRule(getDb(), args),
    "rules:apply": () => applyAllRules(getDb()),
    "rules:knownPlaces": () => knownPlaces(getDb()),
    "rules:addKnownPlace": (args) => addKnownPlace(getDb(), args),
    "rules:starters": () => starterPreview(getDb()),
    "rules:addStarters": (args) => addStarters(getDb(), args),
    // spec 20
    "cash:wallet": () => getCashWallet(getDb()),
    "transactions:addManual": (input) => addManualTransaction(getDb(), input),
    "transactions:editManual": ({ id, input }) => editManualTransaction(getDb(), id, input),
    // spec 65
    "shared:groups": () => listSharedGroups(getDb()),
    "shared:read": (args) => readSharedFile(getDb(), args?.text),
    "shared:preview": (input) => previewSharedImport(getDb(), input),
    "shared:import": (input) => importShared(getDb(), input),
    "shared:setRate": ({ accountId, currency, rate }) => setSharedRate(getDb(), accountId, currency, rate),
    "shared:settleUps": () => settleUps(getDb()),
    "shared:match": ({ id, bankId }) => matchShared(getDb(), id, bankId),
    "shared:unmatch": ({ id }) => unmatchShared(getDb(), id),
    "shared:setTracked": ({ ids, tracked }) => setSharedTracked(getDb(), ids, tracked),
    "shared:restore": ({ states }) => restoreSharedMatches(getDb(), states),
    "shared:remove": ({ accountId }) => removeSharedGroup(getDb(), accountId),
    // spec 72: a bank's own file
    "import:read": (file) => readBankFile(getDb(), file),
    "import:preview": (input) => previewBankFile(getDb(), input),
    "import:run": (input) => {
      const { rows, layout, ...done } = importBankFile(getDb(), input, now());
      logEvent("import", "file", { rows, added: done.added, skipped: done.already, unreadable: done.unreadable, layout });
      return done;
    },
    "import:undo": (args) => undoBankImport(getDb(), args?.undoId, now()),
    // spec 24
    "accounts:balanceChecks": () => balanceChecks(getDb()),
    // spec 23
    "sync:ranges": () => syncRanges(getDb(), now()),
  };
}

/** What the report says about the machine: versions and the OS name, release and architecture only. */
function runningSystem(): ReturnType<DiagDeps["system"]> {
  return {
    electron: process.versions.electron ?? "?",
    chrome: process.versions.chrome ?? "?",
    osName: platform(),
    osRelease: release(),
    arch: arch(),
  };
}

type UpdateChannel = Extract<Channel, `updates:${string}`>;

/** In-app updates (spec 51): every channel only asks the updates service. */
function updateHandlers(updates: UpdatesService): Pick<Handlers, UpdateChannel> {
  return {
    "updates:get": () => updates.get(),
    "updates:check": () => updates.check(),
    "updates:download": () => updates.download(),
    "updates:install": () => {
      updates.install();
      return null;
    },
    "updates:setAutoCheck": (args) => {
      if (typeof args?.on !== "boolean") throw new CodedError("BAD_REQUEST");
      updates.setAutoCheck(args.on);
      return null;
    },
    "updates:autoCheck": () => updates.autoCheck(),
  };
}

/** For callers that pass no updater (tests): it never checks and never touches a file or the network. */
function unsupportedUpdates(): UpdatesService {
  return createUpdates({ supported: false, loadUpdater: () => Promise.reject(new Error("unsupported")), settingsPath: "", emit: () => undefined });
}

type InstallChannel = Extract<Channel, `install:${string}`>;

/** Install and uninstall (spec 58): every channel only asks the installer. */
function installHandlers(installer: Installer): Pick<Handlers, InstallChannel> {
  return {
    "install:state": () => installer.state(),
    "install:run": () => installer.install(),
    "install:decline": () => {
      installer.decline();
      return null;
    },
    "install:uninstall": (args) => {
      if (typeof args?.deleteData !== "boolean") throw new CodedError("BAD_REQUEST");
      return installer.uninstall(args.deleteData);
    },
  };
}

/** For callers that pass no installer (tests): nothing to offer, nothing touched. */
const refuseInstall = (): never => {
  throw new CodedError("BAD_REQUEST");
};
const NO_INSTALLER: Installer = { state: () => ({ kind: "none" }), install: refuseInstall, decline: refuseInstall, uninstall: refuseInstall };
