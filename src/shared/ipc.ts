// The complete list of requests the window can make and events it can hear.
// Adding a channel here (and a handler in main) is the only way to add one.

import type {
  Account,
  Agorot,
  AppInfo,
  AppLink,
  BudgetChange,
  BudgetPlan,
  BudgetStatus,
  IsoMonth,
  BalanceCheck,
  CardBillState,
  CardMode,
  CashWallet,
  AppSettings,
  Category,
  CategoryChange,
  CategoryDeleteResult,
  CategoryInput,
  CategoryPatch,
  DateRange,
  ExclusionState,
  PaidWithState,
  FileSaved,
  FileNotice,
  FileState,
  ReportSaved,
  RouteName,
  TroubleshootingReport,
  WindowFailure,
  GroupFlow,
  PeriodCurve,
  SummedCurve,
  PeriodFlow,
  PeriodSummary,
  KnownPlaceAdded,
  KnownPlaces,
  ManualTransactionInput,
  ProviderId,
  Rule,
  DeletedRule,
  RuleInput,
  RulePreview,
  RulePreviewArgs,
  SettingEntry,
  SettingKey,
  RuleSaved,
  RulesApplied,
  StarterPreview,
  StartersAdded,
  RestoreKeep,
  SyncProgress,
  UpdateState,
  SyncRange,
  SyncResult,
  SyncMode,
  TransactionFilter,
  TransactionPatch,
  TransactionList,
  ThisMonth,
  PeriodTrend,
  MonthlyNet,
  SharedFile,
  SharedGroup,
  SharedImportCounts,
  SharedImportInput,
  SharedImportResult,
  SharedMatchState,
  SharedSettleUp,
  // spec 72
  BankFile,
  BankFileImported,
  BankFileInput,
  BankFilePreview,
  BankFileRead,
  // spec 58
  InstallResult,
  InstallState,
  UninstallResult,
} from "./types";
import type { Result } from "./errors";

export interface IpcContract {
  "app:info": { args: undefined; result: AppInfo };
  /** F27, F28: opens a fixed GitHub page in the browser. */
  "app:openLink": { args: { link: AppLink }; result: null };
  /** Spec 60: main puts its own install command on the clipboard; the window sends no text. */
  "app:copyInstallCommand": { args: undefined; result: null };
  "accounts:list": { args: undefined; result: Account[] };
  "categories:list": { args: undefined; result: Category[] };
  /** The rows, plus each of their days' spending and income for the day headers. */
  "transactions:list": { args: TransactionFilter; result: TransactionList };
  /**
   * With `excluded` in the patch, `before` holds each named row's exclusion as it was, for Undo (spec 13).
   * With `paidWith`, `paidWithBefore` holds each row's value and source as it was (spec 55).
   */
  "transactions:update": {
    args: { ids: number[]; patch: TransactionPatch };
    result: { updated: number; before?: ExclusionState[]; paidWithBefore?: PaidWithState[] };
  };
  /** Undo of Ignore or Count again: puts back each row's exclusion from `before`, in one step. */
  "transactions:restoreExclusions": { args: { states: ExclusionState[] }; result: { updated: number } };
  /** The user's word on card bills: true internal, false spending, null back to automatic. */
  "transactions:setInternal": {
    args: { ids: number[]; internal: boolean | null };
    result: { updated: number; before: CardBillState[] };
  };
  /** "This pays a card I track", naming the card (spec 61). Undo is `transactions:restoreInternal`. */
  "transactions:setCardBill": {
    args: { id: number; accountId: number };
    result: { updated: number; before: CardBillState[] };
  };
  /** Undo of a card-bill answer: puts back each row from `before`, in one step (spec 44 A). */
  "transactions:restoreInternal": { args: { states: CardBillState[] }; result: { updated: number } };
  /** Only rows with status `gone` can be deleted. */
  "transactions:deleteGone": { args: { ids: number[] }; result: { deleted: number } };
  /** Trash (spec 11): trashed rows count nowhere and leave every list until restored. */
  "transactions:trash": { args: { ids: number[] }; result: { updated: number } };
  "transactions:restore": { args: { ids: number[] }; result: { updated: number } };
  /** Deletes every trashed row for good. The window asks the user first. */
  "transactions:emptyTrash": { args: undefined; result: { deleted: number } };
  /** Spec 36: deletes only these trashed rows for good; ids not in Trash are skipped. The window asks first. */
  "transactions:deleteForGood": { args: { ids: number[] }; result: { deleted: number } };
  "accounts:setCardMode": { args: { accountId: number; mode: CardMode }; result: null };
  // ---- Summaries for any range of days (spec 16) ----
  "summary:period": { args: DateRange; result: PeriodSummary };
  /** Spending above income shows as `beyond_income`, never as savings. */
  "summary:periodFlow": { args: DateRange; result: PeriodFlow };
  /** One spending category opened up one level (spec 34), for the Sankey drill-down. */
  "summary:groupFlow": { args: DateRange & { categoryId: number }; result: GroupFlow };
  /**
   * The calendar months the range covers (at least 3, never past this month).
   * With `categoryIds`, `byCategory` has one entry per id in that order, each
   * with everything under it (null: uncategorized), and `spending` is their sum.
   * `average` is the average month over the full months shown (spec 26).
   */
  "summary:periodTrend": {
    args: DateRange & { categoryIds?: (number | null)[] };
    result: PeriodTrend;
  };
  "summary:periodCurves": { args: DateRange & { categoryIds: (number | null)[] }; result: PeriodCurve[] };
  /** spec 38: the chosen categories added up into one curve (1 to 500 ids, each row counted once). */
  "summary:periodCurveSum": { args: DateRange & { categoryIds: (number | null)[] }; result: SummedCurve };
  /** Money left this calendar month (Israel time) and per day until its end (spec 22). */
  "summary:thisMonth": { args: undefined; result: ThisMonth };
  /**
   * Saved or overspent (spec 30): income minus spending per calendar month, the
   * same months as the month-by-month bars, from the first transaction's month on.
   */
  "summary:monthlyNet": { args: DateRange; result: MonthlyNet };
  /** `mode` defaults to quick (spec 32). */
  "sync:start": { args: { provider: ProviderId; mode?: SyncMode }; result: SyncResult };
  /** Stops one provider's sync; the others go on. */
  "sync:cancel": { args: { provider: ProviderId }; result: null };
  /** Throws when the open file cannot sync now. Sync all asks once before it starts several (spec 63). */
  "sync:check": { args: undefined; result: null };
  /** Rules in evaluation order. Every change below reapplies all rules to all rows. */
  "rules:list": { args: undefined; result: Rule[] };
  "rules:update": { args: { id: number; rule: RuleInput }; result: Rule };
  /** spec 43: answers with what `rules:restore` needs to undo it. */
  "rules:delete": { args: { id: number }; result: DeletedRule };
  /** The rule back at its old position, with its exceptions, so every row is as before. */
  "rules:restore": { args: DeletedRule; result: null };
  /** `ids` is every rule id in the new order. */
  "rules:reorder": { args: { ids: number[] }; result: null };
  /** Checks the conditions against today's rows without saving anything. */
  "rules:preview": { args: RulePreviewArgs; result: RulePreview };
  /** A draft rule from the rows the user selected. */
  "rules:suggest": { args: { ids: number[] }; result: RuleInput };
  /** Categories editor (spec 15). Refusals come back as a fixed problem code. */
  "categories:create": { args: CategoryInput; result: CategoryChange };
  "categories:update": { args: { id: number; patch: CategoryPatch }; result: CategoryChange };
  /** Refused while rows or rules use it, unless `moveTo` names where they go first. */
  "categories:delete": { args: { id: number; moveTo: number | null }; result: CategoryDeleteResult };
  /** Remove money accounts from syncing, or add them back. Rows always stay and count. */
  "accounts:setSyncing": { args: { ids: number[]; enabled: boolean }; result: { updated: number } };
  "settings:get": { args: { key: SettingKey }; result: AppSettings[SettingKey] };
  "settings:set": { args: SettingEntry; result: null };
  // ---- spec 13 ----
  /**
   * Creates (`id` null) or updates a rule and reapplies all rules. `alsoChange`
   * names rows the user sorted by hand (from the preview's `handSet`) that this
   * rule may take over once; any other row the user set stays as it is.
   * spec 35: `unticked` names rows the editor showed unticked, which become
   * the rule's exceptions (a row it sorted keeps that, as the user's), and
   * `ticked` names rows it showed ticked, whose exceptions end.
   */
  "rules:save": {
    args: { id: number | null; rule: RuleInput; alsoChange?: number[]; unticked?: number[]; ticked?: number[] };
    result: RuleSaved;
  };
  /** Reapplies every rule to every row now. */
  "rules:apply": { args: undefined; result: RulesApplied };
  /** Per category, the names in its list rules, in category id order. Only categories that have some. */
  "rules:knownPlaces": { args: undefined; result: KnownPlaces[] };
  /** Appends a name to the category's first list rule, or makes one, then reapplies. */
  "rules:addKnownPlace": { args: { categoryId: number; name: string }; result: KnownPlaceAdded };
  /** The starter lists on offer and what they would sort. Saves nothing. */
  "rules:starters": { args: undefined; result: StarterPreview };
  /** Adds the chosen starter lists as ordinary list rules, then reapplies. */
  "rules:addStarters": { args: { keys: string[] }; result: StartersAdded };
  // ---- spec 20: the cash wallet and rows typed by hand ----
  /** The open file's cash wallet, or null before the first row is added. */
  "cash:wallet": { args: undefined; result: CashWallet | null };
  /** Adds a row to the cash wallet, making the wallet on first use. */
  "transactions:addManual": { args: ManualTransactionInput; result: { id: number } };
  /** Changes every field of a row typed by hand. Synced rows are refused. */
  "transactions:editManual": { args: { id: number; input: ManualTransactionInput }; result: { updated: number } };
  // ---- spec 24: balance check ----
  /** One check per bank and card account (not the cash wallet). Read only. */
  "accounts:balanceChecks": { args: undefined; result: BalanceCheck[] };
  // ---- spec 23: delete data, how far back a sync goes ----
  /** Every provider that can sync: its limit and the first day the next sync asks for. */
  "sync:ranges": { args: undefined; result: SyncRange[] };
  // ---- spec 27: budgets ----
  /** Every budgeted category's month and week (Sunday to Saturday) spending. Today is Israel time. */
  "budgets:status": { args: { month: IsoMonth }; result: BudgetStatus };
  /**
   * Sets a spending category's monthly budget in agorot, or clears it with null.
   * spec 37: refused with a fixed problem when it does not fit its parent or the
   * total; `raiseParents` raises them just enough instead.
   */
  "budgets:set": { args: { categoryId: number; monthlyBudget: Agorot | null; raiseParents?: boolean }; result: BudgetChange };
  // ---- spec 37: budgets page ----
  /** The total, the split, the averages over the last full months, and every spending category's line. */
  "budgets:plan": { args: { month: IsoMonth }; result: BudgetPlan };
  /** Sets the month's total budget in agorot, or clears it with null. Refused below the top budgets' sum. */
  "budgets:setTotal": { args: { total: Agorot | null }; result: BudgetChange };
  // ---- spec 47: troubleshooting log and report (F101). Main keeps the text; the window never sends it back. ----
  /** Builds the report from the log and fixed facts, and keeps it as the one Copy and Save use. */
  "diag:report": { args: undefined; result: TroubleshootingReport & { canSend: boolean; waitSeconds: number } };
  /** spec 71: sends the last built report and the note to the project's relay, on the user's click only. */
  "diag:send": { args: { note: string }; result: { id: number } };
  /** Puts the last built report on the clipboard. BAD_REQUEST when none was built. */
  "diag:copy": { args: undefined; result: null };
  /** Asks where to save, then writes the last built report. Null when the user cancels. */
  "diag:save": { args: undefined; result: ReportSaved | null };
  /** Opens the file manager at the file saved last (backup, CSV or report), selected. BAD_REQUEST when none was saved. */
  "files:showSaved": { args: undefined; result: null };
  /** A window failure: a fixed kind and the page it happened on. Main checks both and logs one line. */
  "diag:windowError": { args: { failure: WindowFailure; route: RouteName }; result: null };
  // ---- spec 56: CoinLeak files. The window never sends a path: main asks the user and keeps it. ----
  "file:state": { args: undefined; result: FileState };
  /** Asks for a `.coinleak` file, checks it and opens it. Nothing on Cancel. */
  "file:open": { args: undefined; result: null };
  /** `index` into `FileState.recent`. */
  "file:openRecent": { args: { index: number }; result: null };
  "file:removeRecent": { args: { index: number }; result: null };
  /** Start new, step one: asks where to save. Null when the user cancels. */
  "file:chooseNew": { args: undefined; result: { name: string } | null };
  /**
   * Start new, step two: writes the chosen file and opens it. From another file,
   * asks for that file first; false when the user cancels.
   */
  "file:startNew": { args: { from: "empty" | "demo" } | { from: "file"; keep: RestoreKeep }; result: boolean };
  /** Opens fresh demo data with no file. */
  "file:tryDemo": { args: undefined; result: null };
  /** Asks where to save, then writes a copy; the open file stays in use. Null when the user cancels. */
  "file:saveCopy": { args: undefined; result: FileSaved | null };
  /** Opens the copy saved last in this run, in place of the open file. */
  "file:openCopy": { args: undefined; result: null };
  /** Opens the file manager at the open file. */
  "file:showInFolder": { args: undefined; result: null };
  /** The file was changed elsewhere: take that version (ours is kept beside it) or write ours over it. */
  "file:resolveConflict": { args: { use: "theirs" | "mine" }; result: null };
  "file:dismissNotice": { args: { kind: FileNotice["kind"] }; result: null };
  /**
   * Spec 57: asks where to save one of `FileState.oldProfiles`, writes the file
   * there and opens it. Null when the user cancels.
   */
  "file:saveOldProfile": { args: { id: string }; result: FileSaved | null };
  /** Deletes everything CoinLeak keeps in its data folder. Files elsewhere are not touched. Refused while a sync runs. */
  "data:wipeAll": { args: undefined; result: null };
  /** Asks where to save, then writes the open file's transactions as a CSV file. Null when the user cancels. */
  "backup:exportCsv": { args: undefined; result: FileSaved | null };
  // ---- spec 65: shared expenses. The window reads the file the user gave it and sends its text, never a path. ----
  "shared:groups": { args: undefined; result: SharedGroup[] };
  /** What is in an export, to ask who the user is and where categories go. Saves nothing. */
  "shared:read": { args: { text: string }; result: SharedFile };
  "shared:preview": { args: SharedImportInput; result: SharedImportCounts };
  "shared:import": { args: SharedImportInput; result: SharedImportResult };
  /** `rate` in ten-thousandths of a shekel for one unit, or null to unset it. */
  "shared:setRate": { args: { accountId: number; currency: string; rate: number | null }; result: null };
  /** The settle-ups no bank line is linked to. */
  "shared:settleUps": { args: undefined; result: SharedSettleUp[] };
  /** "This bank line is that settle-up." `before` is for `shared:restore`. */
  "shared:match": { args: { id: number; bankId: number }; result: { before: SharedMatchState[] } };
  /** The bank line counts in full again. */
  "shared:unmatch": { args: { id: number }; result: { before: SharedMatchState[] } };
  /** Whether CoinLeak has the payments of these expenses, which the user paid. */
  "shared:setTracked": { args: { ids: number[]; tracked: boolean }; result: { before: SharedMatchState[]; beforeHistory: number } };
  /** Undo of the three above. */
  "shared:restore": { args: { states: SharedMatchState[] }; result: null };
  /** Deletes the group and its rows. The window asks first. */
  "shared:remove": { args: { accountId: number }; result: { deleted: number } };
  // ---- spec 72: a bank's own CSV or Excel file. Main reads the bytes; nothing is saved before `import:run`. ----
  "import:read": { args: BankFile; result: BankFileRead };
  "import:preview": { args: BankFileInput; result: BankFilePreview };
  "import:run": { args: BankFileInput; result: BankFileImported };
  /** Takes out what that import added. BAD_REQUEST once another file is open. */
  "import:undo": { args: { undoId: number }; result: { removed: number } };
  // ---- spec 51: in-app updates (F108). Nothing downloads or installs without a click. ----
  /** The current update state. */
  "updates:get": { args: undefined; result: UpdateState };
  /** A check now, even with automatic checks off. BAD_REQUEST while checking, downloading or ready. */
  "updates:check": { args: undefined; result: UpdateState };
  /** Downloads the version found. BAD_REQUEST unless one is available; UPDATE_FAILED if it fails. */
  "updates:download": { args: undefined; result: UpdateState };
  /** Closes, installs the downloaded version and starts again. BAD_REQUEST unless one is ready. */
  "updates:install": { args: undefined; result: null };
  /** Turns the automatic check (10 s after start, then every 4 hours) on or off. */
  "updates:setAutoCheck": { args: { on: boolean }; result: null };
  "updates:autoCheck": { args: undefined; result: boolean };
  // ---- spec 69: What's new after an update ----
  /** True until the user closes the window, after an update that has news. */
  "news:due": { args: undefined; result: boolean };
  "news:seen": { args: undefined; result: null };
  // ---- spec 58: install and uninstall ----
  /** What this run can install or uninstall. */
  "install:state": { args: undefined; result: InstallState };
  /** Moves the AppImage to ~/Applications, adds it to the launcher and restarts from there. */
  "install:run": { args: undefined; result: InstallResult };
  /** "Not now": the first-run question is not asked again for this file. */
  "install:decline": { args: undefined; result: null };
  /** Uninstalls and quits. On Windows, opens Windows' uninstaller (`deleteData` is not used there). */
  "install:uninstall": { args: { deleteData: boolean }; result: UninstallResult };
}

export interface IpcEvents {
  "sync:progress": SyncProgress;
  /** spec 51: every change of the update state. */
  "updates:state": UpdateState;
  /** spec 56: the open file, its saved state, the recent list or a notice changed. */
  "file:state": FileState;
}

export type Channel = keyof IpcContract;
export type EventName = keyof IpcEvents;
export type Args<C extends Channel> = IpcContract[C]["args"];
export type Res<C extends Channel> = IpcContract[C]["result"];

export const CHANNELS = [
  "app:info",
  "app:openLink",
  "app:copyInstallCommand",
  "accounts:list",
  "categories:list",
  "transactions:list",
  "transactions:update",
  "transactions:restoreExclusions",
  "transactions:setInternal",
  "transactions:setCardBill",
  "transactions:restoreInternal",
  "transactions:deleteGone",
  "transactions:trash",
  "transactions:restore",
  "transactions:emptyTrash",
  "transactions:deleteForGood",
  "accounts:setCardMode",
  "summary:period",
  "summary:periodFlow",
  "summary:groupFlow",
  "summary:periodTrend",
  "summary:periodCurves",
  "summary:periodCurveSum",
  "summary:thisMonth",
  "summary:monthlyNet",
  "sync:start",
  "sync:cancel",
  "sync:check",
  "rules:list",
  "rules:update",
  "rules:delete",
  "rules:restore",
  "rules:reorder",
  "rules:preview",
  "rules:suggest",
  "categories:create",
  "categories:update",
  "categories:delete",
  "accounts:setSyncing",
  "settings:get",
  "settings:set",
  "rules:save",
  "rules:apply",
  "rules:knownPlaces",
  "rules:addKnownPlace",
  "rules:starters",
  "rules:addStarters",
  "cash:wallet",
  "transactions:addManual",
  "transactions:editManual",
  "accounts:balanceChecks",
  // spec 23
  "sync:ranges",
  // spec 27
  "budgets:status",
  "budgets:set",
  // spec 37
  "budgets:plan",
  "budgets:setTotal",
  // spec 56
  "file:state",
  "file:open",
  "file:openRecent",
  "file:removeRecent",
  "file:chooseNew",
  "file:startNew",
  "file:tryDemo",
  "file:saveCopy",
  "file:openCopy",
  "file:showInFolder",
  "file:resolveConflict",
  "file:dismissNotice",
  // spec 57
  "file:saveOldProfile",
  "data:wipeAll",
  "backup:exportCsv",
  // spec 65
  "shared:groups",
  "shared:read",
  "shared:preview",
  "shared:import",
  "shared:setRate",
  "shared:settleUps",
  "shared:match",
  "shared:unmatch",
  "shared:setTracked",
  "shared:restore",
  "shared:remove",
  // spec 72
  "import:read",
  "import:preview",
  "import:run",
  "import:undo",
  "diag:report",
  "diag:copy",
  "diag:save",
  "diag:send",
  "files:showSaved",
  "diag:windowError",
  // spec 51
  "updates:get",
  "updates:check",
  "updates:download",
  "updates:install",
  "updates:setAutoCheck",
  "updates:autoCheck",
  // spec 69
  "news:due",
  "news:seen",
  // spec 58
  "install:state",
  "install:run",
  "install:decline",
  "install:uninstall",
] as const satisfies readonly Channel[];

// Main and preload register only CHANNELS, so a channel missing here would
// fail only at runtime. This line stops the build instead, naming the
// missing channel in the error.
type Unlisted = Exclude<Channel, (typeof CHANNELS)[number]>;
export const EVERY_CHANNEL_LISTED: [Unlisted] extends [never] ? true : Unlisted = true;

export const EVENTS = ["sync:progress", "updates:state", "file:state"] as const satisfies readonly EventName[];

/** What the preload script exposes as `window.coinleak`. */
export interface CoinLeakBridge {
  invoke<C extends Channel>(channel: C, args: Args<C>): Promise<Result<Res<C>>>;
  on<E extends EventName>(event: E, listener: (payload: IpcEvents[E]) => void): () => void;
}
