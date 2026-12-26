// Every piece of English text in the window, in one place, so a Hebrew
// version can be added later without hunting through components.

import { PROVIDERS } from "@shared/providers";
import type { DevBuild, PaidWith, ProviderId, SyncStage } from "@shared/types";

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IL")} ${n === 1 ? one : many}`;

export const s = {
  app: {
    name: "CoinLeak",
    tagline: "Your money, kept local",
  },

  nav: {
    version: (v: string) => `CoinLeak ${v}`,
    devMark: "dev",
    devMarkHint: "A development build, not a release",
    /** "+18": commits since the release. */
    sinceRelease: (commits: number) => `+${commits}`,
    buildDay: (day: string, edited: boolean) => `· ${day}${edited ? ", edited" : ""}`,
    buildHint: ({ commit, edited, commits, feature }: DevBuild, version: string) =>
      [
        commits === null ? null : `${plural(commits, "commit", "commits")} after release ${version}`,
        feature && `Last feature: ${feature}`,
        `Built from commit ${commit}${edited ? ", with changes not yet committed" : ""}`,
      ]
        .filter(Boolean)
        .join("\n"),
    home: "Home",
    transactions: "Transactions",
    categories: "Categories",
    accounts: "Finance accounts",
    settings: "Settings",
  },

  time: {
    justNow: "just now",
    minutes: (n: number) => `${n} min ago`,
    hours: (n: number) => (n === 1 ? "an hour ago" : `${n} hours ago`),
    yesterday: (at: string) => `yesterday at ${at}`,
    days: (n: number) => `${n} days ago`,
  },

  month: {
    previous: "Previous month",
    next: "Next month",
    hint: "Use the left and right arrow keys to change month",
  },

  sync: {
    button: "Sync",
    title: "Sync your finance accounts",
    intro: "A private browser opens on your bank's own website. You log in there, and CoinLeak downloads your transactions.",
    syncOne: "Sync",
    cancel: "Cancel",
    never: "Not synced yet",
    lastSynced: (when: string) => `Synced ${when}`,
    stage: {
      opening_browser: "Opening a private browser",
      waiting_for_login: "Waiting for you to log in",
      downloading: "Downloading transactions",
      saving: "Saving to this computer",
      done: "All done",
      failed: "Sync stopped",
    } satisfies Record<SyncStage, string>,
    stageShort: {
      opening_browser: "Opening browser",
      waiting_for_login: "Log in to continue",
      downloading: "Downloading",
      saving: "Saving",
      done: "Done",
      failed: "Stopped",
    } satisfies Record<SyncStage, string>,
    loginTitle: "Log in to your bank in the window that just opened",
    loginBody: "Your password goes only to the bank's own page. CoinLeak never sees it.",
    upToDate: (provider: string) => `${provider} is up to date`,
    // spec 64
    nothingSent: (provider: string) => `${provider} sent nothing for your accounts`,
    nothingSentHint: "That is normal when you have not used them lately. If you have, compare with its website.",
    added: (provider: string, n: number) => `${plural(n, "new transaction", "new transactions")} from ${provider}`,
    updated: (n: number) => plural(n, "row updated", "rows updated"),
  },

  // Names come from the provider registry (src/shared/providers.ts, spec 08).
  providers: Object.fromEntries(
    PROVIDERS.map((p) => [p.id, { name: p.name, short: p.short, kind: p.kind === "bank" ? "Bank" : "Credit cards" }]),
  ) as Record<ProviderId, { name: string; short: string; kind: string }>,

  common: {
    uncategorized: "Uncategorized",
    other: "Other",
    clear: "Clear",
    transactions: (n: number) => plural(n, "transaction", "transactions"),
  },

  empty: {
    noDataTitle: "Nothing here yet",
    noDataBody: "Add your bank and cards on the Finance accounts page, sync them, and your money will show up here.",
    goToAccounts: "Go to Finance accounts",
    errorTitle: "That did not load",
  },

  welcome: {
    eyebrow: "Welcome to CoinLeak",
    title: "Let's see where your money goes.",
    body: "CoinLeak brings your bank and credit cards together in one calm place, right here on this computer. Sync once, and your spending shows up here.",
    start: "Sync your first account",
    features: [
      { title: "Sync in one click", body: "Bring in your bank and credit cards whenever you like." },
      { title: "Every shekel once", body: "Card bills are matched to the card's own purchases." },
      { title: "Gentle, clear charts", body: "See where it goes, month by month." },
    ],
    promiseTitle: "You log in on your bank's own page",
    promiseBody:
      "CoinLeak opens your bank's real website in a private window. You type your password there. CoinLeak never sees it and never stores it.",
    local: "Everything stays in one file on this computer.",
    fileAsk: "Already have a CoinLeak file?",
    fileLink: "Open it",
  },

  home: {
    title: "Home",
    todayLine: (today: string, daysLeft: number) =>
      `${today} · ${daysLeft === 1 ? "last day of the month" : `${plural(daysLeft, "day", "days")} to go`}`,
    pastLine: (month: string) => `Looking back at ${month}`,
    headlineSoFar: "You've spent",
    headlineSoFarTail: "so far this month.",
    headlinePast: "You spent",
    headlinePastTail: (month: string) => `in ${month}.`,
    nothingYet: "Nothing spent yet this month.",
    nothingPast: (month: string) => `No spending in ${month}.`,
    vsLess: (amount: string) => `${amount} less`,
    vsMore: (amount: string) => `${amount} more`,
    vsSameDay: (month: string) => ` than by this day in ${month}.`,
    vsWholeMonth: (month: string) => ` than in ${month}.`,
    vsSame: (month: string) => `About the same as ${month}.`,
    thatIs: "That's ",
    income: "Income",
    spent: "Spent",
    left: "What was left",
    leftSoFar: "Left so far",
    overspent: "Spent more than came in",
    belowFromSavings: "Because of savings, not spending",
    incomeHint: "Salary and other money in",
    spentHint: "After refunds, card bills counted once",
    leftHint: "Income minus spending",
    review: (n: number) => `${plural(n, "transaction needs", "transactions need")} a look`,
    curveTitle: "Spending through the month",
    curveByDay: (day: number, month: string) => `by day ${day} in ${month}`,
    curveEmpty: "No spending to draw yet.",
    donutTitle: "Where it went",
    donutCenter: "spent",
    donutEmpty: "No spending this month.",
    trendTitle: "Last 12 months",
    trendEmpty: "Not enough history yet.",
    trendHint: "Click a bar to see that month's transactions",
  },

  transactions: {
    title: "Transactions",
    all: "All",
    needsReview: "Needs review",
    searchPlaceholder: "Search descriptions and notes",
    filteredBy: "Showing",
    clearFilter: "Clear filter",
    daySpent: "spent",
    dayBack: "back",
    addCashOn: (day: string) => `Add cash on ${day}`,
    pending: "Pending",
    pendingHint: "Not final yet. The amount or date can still change.",
    installment: (n: number, total: number) => `${n} of ${total}`,
    foreign: (amount: string) => `Paid ${amount}`,
    awaitingShekels: "Shekel amount when it settles",
    awaitingShekelsHint: "Paid abroad and still pending. The bank sets the amount in shekels when it settles, and it counts from then.",
    chooseCategory: "Choose a category",
    reason: {
      internal: "Card bill",
      paysCard: (card: string, digits: string) => `Pays ${card} ··${digits}`,
      internalColumn: "Counted on the card",
      internalColumnFor: (card: string, digits: string) => `Counted on ${card} ··${digits}`,
      internalHint: "This pays a card you track here. Its purchases are counted one by one instead, so this line is not counted.",
      internalHintFor: (card: string, digits: string) =>
        `This pays ${card} ··${digits}, a card you track here. Its purchases are counted one by one instead, so this line is not counted.`,
      excluded: "Excluded",
      excludedHint: "You chose not to count this one.",
      refund: "Refund",
      possibleCardBill: "Card bill?",
      possibleCardBillFor: (card: string, digits: string) => `Card bill? ${card} ··${digits}`,
      possibleCardBillHint:
        "Looks like a card payment, but no purchases on your synced cards add up to it (or that card is not synced here). It counts as spending until you mark it.",
    },
    emptyTitle: (when: string) => `No transactions from ${when}`,
    emptyBody: "Pick another month, or sync your accounts to bring in new ones.",
    noMatchTitle: "Nothing matches",
    noMatchBody: "Try a different search, or clear the filters.",
    reviewDoneTitle: "All caught up",
    reviewDoneBody: "Nothing this month needs a look. Nice.",
    selected: (n: number) => `${n.toLocaleString("en-IL")} selected`,
    categorize: "Categorize",
    clearSelection: "Clear selection",
    select: "Select",
    categorized: (name: string, n: number) =>
      n === 1 ? `Moved to ${name}` : `Moved ${plural(n, "transaction", "transactions")} to ${name}`,
    uncategorizedDone: (n: number) => (n === 1 ? "Category removed" : `Removed the category from ${n} transactions`),
    count: (n: number) => plural(n, "transaction", "transactions"),
  },

  review: {
    cardBillTitle: "Is this a card bill?",
    cardBillTitleFor: (card: string, digits: string) => `Is this a card bill for ${card} ··${digits}?`,
    // spec 61: several cards of one company, and why the line did not pair.
    cardBillTitleCompany: (company: string) => `Is this a ${company} card bill?`,
    cardBillBody: "It counts as spending for now.",
    cardBillWhy: {
      sameAmountFar: (card: string, days: number) =>
        `A ${card} charge of the same amount is ${plural(days, "day", "days")} away.`,
      sameAmountTaken: (card: string) => `The ${card} charge of the same amount already pays another bank line.`,
      billDayDiffers: (card: string, gap: string) => `The ${card} bill around then differs by ${gap}.`,
      noPurchase: "No synced card has a charge like this. If it pays a card you do not sync, it is spending.",
      noCard: "No synced card fits this line. If it pays a card you do not sync, it is spending.",
    },
    cardName: (card: string, digits: string) => `${card} ··${digits}`,
    whichCard: "Which card does it pay?",
    tracked: "This pays a card I track",
    spending: "This is spending",
    internalTitle: "A card bill, not counted",
    internalTitleFor: (card: string, digits: string) => `Pays ${card} ··${digits}, not counted`,
    countIt: "Count it as spending",
    countItHint: "This line is a real expense, not a card bill.",
    letDecide: "Let CoinLeak decide",
    letDecideHint: "Match it to a card you track, automatically.",
    answered: {
      tracked: "Marked as a card bill",
      trackedBody: "Its card's purchases are counted instead.",
      spending: "Counted as spending",
      auto: "CoinLeak will decide this one",
    },
    undo: "Undo",
    undone: "Back as it was",
    goneChip: "No longer reported by the bank",
    goneHint: "This was a pending charge, and the bank's latest download no longer has it. It is not counted.",
    goneColumn: "Not counted",
    goneTitle: "The bank dropped this pending charge.",
    goneBody: "It is not counted.",
    delete: "Delete",
    keep: "Keep",
    deleted: "Deleted",
    deletedBody: "It was not counted anywhere.",
    kept: "Kept",
    keptBody: "It stays in your list and is still not counted.",
    // spec 59: a dropped row the user counts anyway.
    droppedChip: "Dropped by the bank, counted",
    droppedHint: "The bank no longer reports this pending charge. You chose to count it.",
    countedToast: "Counted",
    notCountedToast: "Not counted",
  },

  picker: {
    search: "Find a category",
    noMatch: "No category by that name",
    spending: "Spending",
    income: "Income",
    none: "No category",
    // spec 52: a new category from the picker
    newCategory: "+ New category",
    newNamed: (name: string) => `+ New category "${name}"`,
    formName: "Name",
    formKind: "Kind",
    formInside: "Inside",
    topLevel: "Top level",
    createAndUse: "Create and use",
    creating: "Creating...",
    back: "Back",
  },

  categories: {
    title: "Categories",
    spending: "Spending",
    income: "Income",
    noSpend: "Nothing yet",
    emptyTitle: "No categories yet",
    emptyBody: "Categories arrive with your first sync.",
  },

  accounts: {
    title: "Finance accounts",
    intro: "Each sync opens your bank's own login page. You type your password there, never in CoinLeak, and the app never sees or stores it.",
    bankAccount: "Bank account",
    card: "Card",
    cardModeLabel: "How this card is paid",
    cardMode: { credit: "Billed monthly", debit: "Charged per purchase" },
    cardModeHelp: {
      credit: "Purchases add up to one card bill on your bank statement each month.",
      debit: "Each purchase leaves your bank account on its own, within a few days.",
    },
    cardModeSaved: (card: string, mode: string) => `${card} is now ${mode.toLowerCase()}`,
    cardModeSavedBody: "Card bills were matched again.",
    noAccounts: "No finance accounts yet. Sync once and they will appear here.",
    safeTitle: "Safe by design",
    safe: [
      "Your password goes only to the bank's own website.",
      "The sync browser is private and is deleted right after.",
      "Your data stays in one file on this computer.",
    ],
  },

  settings: {
    title: "Settings",
    appearance: "Appearance",
    appearanceHint: "Pick how CoinLeak looks. System follows your computer.",
    theme: { system: "System", light: "Light", dark: "Dark" },
    data: "Your data",
    dataHint: "CoinLeak keeps its working copy and its logs in this folder. Your money data itself is in your CoinLeak file.",
    dataFolder: "Data folder",
    version: "Version",
    devBuild: "Development build",
    privacyTitle: "Privacy",
    privacy:
      "CoinLeak has no account, no cloud and no tracking. It only goes online while you sync, and then only to your bank.",
    aboutBody:
      "Design and ideas from Spent by Shaya16. Transactions are downloaded with israeli-bank-scrapers.",
  },

  errors: {
    notFoundTitle: "Page not found",
    notFoundBody: "That page does not exist. Let's go home.",
    crashTitle: "Something went wrong",
    crashBody: "CoinLeak couldn't show this screen. Go home and try again.",
    goHome: "Go home",
    // What failed, said plainly. Shown when the app gives no coded reason.
    loadFailed: "Failed to load this.",
    tryAgain: "Try again. If it keeps happening, restart CoinLeak.",
    failed: {
      addCash: "Failed to add the transaction.",
      editCash: "Failed to save the transaction.",
      note: "Failed to save the note.",
      update: "Failed to change the transactions.",
      syncing: "Failed to change which accounts sync.",
      sync: "The sync failed.",
      banksList: "Failed to save your list of banks.",
      rules: "Failed to change the rules.",
      categories: "Failed to change the categories.",
    },
  },

  rules: {
    nav: "Rules",
    title: "Rules",
    intro: "Rules sort your transactions for you, so each shop only needs sorting once.",
    yoursWin: "Anything you sorted by hand stays the way you left it.",
    newRule: "New rule",
    count: (n: number) => plural(n, "rule", "rules"),
    emptyTitle: "No rules yet",
    emptyBody: "A rule puts the same shop in the same category every time, so you only sort it once.",
    emptyAction: "Make your first rule",
    emptyTip: "Or select a few transactions and choose Make a rule.",
    off: "Off",
    toggle: (name: string) => `Use the rule ${name}`,
    edit: "Edit rule",
    delete: "Delete rule",
    moveUp: "Move up",
    moveDown: "Move down",
    drag: "Drag to reorder",
    deleted: (name: string) => `Deleted “${name}”`,
    deletedBody: "Its transactions go back to how they were, unless another rule fits.",
    restored: "Rule restored",
    saved: (name: string) => `Saved “${name}”`,
    savedBody: "It sorts matching transactions, past and future.",

    sentence: {
      when: "If ",
      field: { description: "the description", memo: "the memo" },
      mode: { contains: "contains", starts_with: "starts with", equals: "is exactly", regex: "matches the pattern" },
      onAccount: "it's on ",
      direction: { out: "it's money going out", in: "it's money coming in" },
      between: "the amount is between ",
      exactly: "the amount is exactly ",
      atLeast: "the amount is at least ",
      atMost: "the amount is at most ",
      and: " and ",
      listComma: ", ",
      then: ", ",
      set: "set ",
      exclude: "don't count it",
      count: "always count it",
      noAction: "choose what happens",
      emptyText: "…",
      unknownCategory: "a removed category",
      unknownAccount: "a removed account",
      end: ".",
    },

    editor: {
      newTitle: "New rule",
      editTitle: "Edit rule",
      draftTitle: "Make a rule",
      subtitle: "Sorts matching transactions now, and again after every sync.",
      draftSubtitle: "Drafted from the transactions you picked. Change anything you like.",
      name: "Name",
      namePlaceholder: "Optional. Named after the text if left empty",
      when: "If",
      field: { description: "Description", memo: "Memo" },
      mode: { contains: "Contains", starts_with: "Starts with", equals: "Is exactly" },
      patternMode: "Pattern",
      textPlaceholder: "Text to look for",
      patternPlaceholder: "A pattern, like netflix|spotify",
      onlyWhen: "Only when",
      optional: "Optional",
      account: "It's on one account",
      chooseAccount: "Choose an account",
      amount: "The amount is between",
      amountAnd: "and",
      anyAmount: "any",
      direction: "The money is",
      directionOption: { out: "Going out", in: "Coming in" },
      then: "Then",
      category: "Set the category",
      chooseCategory: "Choose a category",
      exclude: "Don't count it",
      excludeHint: "Leaves matching transactions out of every total.",
      advanced: "Advanced",
      regex: "Match a pattern instead of plain text",
      regexHint: "A regular expression. Case and extra spaces are ignored.",
      alwaysCount: "Always count it",
      alwaysCountHint: "Stops later rules from excluding these.",
      enabled: "Rule is on",
      save: "Save rule",
      cancel: "Cancel",
      close: "Close",
      needsText: "Type the text to look for.",
      needsAction: "Choose a category, or choose not to count it.",
      badAmount: "Use a number, like 60 or 59.90.",
      amountOrder: "Put the smaller amount first.",
      badPattern: "This pattern does not work yet. Check it, or turn the pattern off.",
      riskyPattern: "This pattern could make CoinLeak freeze: avoid a repeat inside a repeat, like (\\d+)+.",
    },

    preview: {
      title: "Preview",
      matches: (n: number) => (n === 0 ? "No matches yet" : `Matches ${plural(n, "transaction", "transactions")}`),
      typeSomething: "Type some text, and the transactions it fits show up here.",
      none: "Nothing fits right now. That's fine: it will sort new ones after a sync.",
      yours: "Sync and Apply now never change a category you set by hand.",
      broken: "Fix the pattern to see a preview.",
    },

    chip: {
      hint: (name: string) => `Sorted by the rule “${name}”. Click to open it.`,
      unknown: "Sorted by a rule. Click to open it.",
      fallback: "Rule",
    },

    makeRule: "Make a rule",
    offerLead: "Always put ",
    offerInto: " in ",
    offerEnd: "?",
    offerBody: "A rule can sort it for you from now on.",
    // spec 48 B: what else the rule would sort; `about` when the preview listed only a sample.
    offerAlso: (others: number, uncategorized: number, about: boolean) => {
      const some = (n: number) => (about ? `about ${n}` : String(n));
      const first = `Also sorts ${some(others)} other transaction${others === 1 ? "" : "s"}`;
      if (uncategorized === 0) return `${first}.`;
      if (others === 1) return `${first}, uncategorized now.`;
      return `${first}, ${uncategorized === others && !about ? "all" : some(uncategorized)} of them uncategorized now.`;
    },
  },

  // spec 12
  today: {
    label: "Today",
    hint: "Back to this month",
  },

  curves: {
    title: "Spending by category through the month",
    empty: "No spending in this category to draw yet.",
    emptyTop: "No spending to draw yet.",
    hint: "Click a line to look inside it, or to go back",
    legendHint: "Click a name to hide or show its line. Enter looks inside it.",
    sumHint: "The categories you chose, added up",
    /** spec 48 A: what a point on a line is. */
    byDay: (day: number, month: string) => `by day ${day} in ${month}`,
  },

  // spec 10
  money: {
    add: "Add a bank or card",
    addTitle: "Add a bank or card",
    addIntro: "Pick where your money is. You log in on its own website when you sync, never in CoinLeak.",
    group: { bank: "Banks", card: "Credit cards" },
    experimental: "Experimental",
    experimentalHint: "Works in tests, not yet confirmed on a real account.",
    added: "Added",
    whyMissing: "Why isn't my bank here?",
    whyMissingIntro: "CoinLeak syncs only where you can log in on the bank's own website, so your password never passes through the app. These can't be synced right now.",
    addedTitle: (name: string) => `${name} is ready to sync`,
    addedBody: "Sync now to log in on its own website and bring in your finance accounts. You can also do it later from the Sync button.",
    syncNow: "Sync now",
    later: "Later",
    close: "Close",
    back: "Back",
    remove: "Remove",
    removed: (name: string) => `Removed ${name}`,
    nothingTitle: "No banks or cards yet",
    nothingBody: "Add your bank and credit cards, then sync them to bring in your money.",
    neverSynced: "never synced",
    syncedToday: (at: string) => `synced today ${at}`,
    syncedYesterday: (at: string) => `synced yesterday ${at}`,
    syncedOn: (date: string) => `synced ${date}`,
    // spec 64
    nothingSent: (synced: string) => `${synced}, nothing sent for it`,
    accountLine: (label: string, when: string) => `${label}: ${when}`,
  },

  // spec 11
  rowMenu: {
    open: "More actions",
    makeRule: (business: string) => `Make a rule for ${business}`,
    makeRuleMany: (n: number) => `Make a rule for these ${n}`,
    ignore: "Ignore",
    ignoreHint: "Leave it out of every total",
    countAgain: "Count again",
    trash: "Move to trash",
    trashHint: "Restore it any time from Trash",
    forSelection: (n: number) => plural(n, "selected transaction", "selected transactions"),
    ignored: (n: number) => (n === 1 ? "Ignored. It no longer counts." : `Ignored ${n} transactions. They no longer count.`),
    counted: (n: number) => (n === 1 ? "Counted again" : `Counting ${n} transactions again`),
    trashed: (n: number) => (n === 1 ? "Moved to trash" : `Moved ${n} transactions to trash`),
    trashedBody: "It counts nowhere until you restore it from Trash.",
    noSuggestion: "Could not make a rule from this one.",
    // spec 59: on rows the bank dropped.
    countAnyway: (n: number) => (n === 1 ? "Count it anyway" : "Count them anyway"),
    countAnywayHint: "Add it to your totals",
    dontCount: (n: number) => (n === 1 ? "Don't count it" : "Don't count them"),
    dontCountHint: "Leave it out of every total again",
  },
  bulk: {
    makeRule: "Make a rule",
    ignore: "Ignore",
    trash: "Trash",
  },
  // spec 55 (F115): how a transaction was paid. A label only; no total changes.
  paidWith: {
    /** In the order they are listed everywhere. */
    label: {
      cash: "Cash",
      bit: "Bit",
      paybox: "PayBox",
      card: "Card",
      transfer: "Bank transfer",
      standing_order: "Standing order",
      other: "Other",
    } satisfies Record<PaidWith, string>,
    menu: "Paid with",
    menuHint: "How it was paid. Only a label: no total changes.",
    bulk: "Paid with...",
    bulkLabel: "Paid with, for the selected transactions",
    notSet: "Not set",
    filter: "Paid with",
    chip: (label: string) => `Paid with ${label}`,
    chipNotSet: "Paid with: not set",
    guessed: "Guessed from the bank's text. Choose it yourself to keep it.",
    chosen: "Chosen by you",
    done: (label: string, n: number) => (n === 1 ? `Paid with ${label}` : `${n} transactions marked as paid with ${label}`),
    cleared: (n: number) => (n === 1 ? "Paid with cleared" : `Paid with cleared on ${n} transactions`),
  },
  cardBills: {
    show: (n: number) => (n === 1 ? "Show 1 card bill" : `Show ${n} card bills`),
    hide: "Hide card bills",
    // spec 65: settle-ups from Splitwise do not count either.
    showWithSettleUps: (n: number) => `Show ${n} not counted (card bills, settle-ups)`,
    hideWithSettleUps: "Hide card bills and settle-ups",
    hint: "Bank lines that pay a card you track. They never count: the card's own purchases do.",
  },
  trash: {
    nav: "Trash",
    title: "Trash",
    subtitle: "Transactions you moved here count nowhere. Restore them any time.",
    empty: "Trash is empty. Anything you move here waits until you restore it.",
    restore: "Restore",
    restoreSelected: (n: number) => `Restore ${n}`,
    restored: (n: number) => (n === 1 ? "Restored. It counts again." : `Restored ${n} transactions`),
    emptyTrash: "Empty trash",
    confirmTitle: "Empty the trash?",
    confirmBody: (n: number) =>
      `This deletes ${plural(n, "transaction", "transactions")} for good. A later sync will not bring them back.`,
    confirm: "Delete for good",
    cancel: "Keep them",
    emptied: (n: number) => (n === 1 ? "Deleted 1 transaction for good" : `Deleted ${n} transactions for good`),
    count: (n: number) => `${plural(n, "transaction", "transactions")} in trash`,
  },

  // spec 14
  flow: {
    title: "Where the money went",
    hint: "Point at a category for its transactions",
    empty: "The flow shows once the month has both income and spending.",
    income: "Income",
    moneyIn: "Money in",
    otherIncome: "Other income",
    refunds: (name: string) => `${name} refunds`,
    fromSavings: "From savings / earlier months",
    left: "Left",
    shareOfIncome: "of income",
    noIncome: "No income this month",
    movedToSavings: "Moved to savings",
    takenFromSavings: "Taken from savings",
    movedHint: "Not spending: still your money",
    takenHint: "Not income: your own money back",
    pickerTransfer: "Between my pockets",
  },

  // spec 15
  catEdit: {
    add: "New category",
    addMeta: "New group",
    edit: (name: string) => `Edit ${name}`,
    move: (name: string) => `Move ${name}`,
    newTitle: "New category",
    newMetaTitle: "New group",
    newMetaIntro: "A group sits at the top level and holds categories, like Shopping holds Online shopping and Clothes & Shoes.",
    editTitle: "Edit category",
    editMetaTitle: "Edit group",
    name: "Name",
    namePlaceholder: "For example: Books",
    emoji: "Emoji",
    emojiHint: "Pick one or type your own",
    color: "Color",
    kind: "Kind",
    kinds: { expense: "Spending", income: "Income", transfer: "Between my pockets" } as Record<string, string>, // spec 48 B, owner 2026-12-05: may change later
    noGroup: "None (top level)",
    save: "Save",
    create: "Create",
    cancel: "Cancel",
    delete: "Delete",
    saved: (name: string) => `Saved ${name}`,
    created: (name: string) => `Created ${name}`,
    moved: (name: string, group: string) => `Moved ${name} to ${group}`,
    movedTop: (name: string) => `${name} is now a group of its own`,
    deleted: (name: string) => `Deleted ${name}`,
    usage: (rows: number, rules: number) =>
      [rows > 0 ? plural(rows, "transaction", "transactions") : null, rules > 0 ? plural(rules, "rule", "rules") : null]
        .filter(Boolean)
        .join(" and "),
    dragHint: "Drag a category onto another group to move it, or use its Move button.",
    dropHere: "Drop here",
    dropTop: "Drop here to make it a group of its own",
    moveTitle: (name: string) => `Move ${name}`,
    moveTop: "Top level, a group of its own",
    current: "Current",
    deleteTitle: (name: string) => `Delete ${name}?`,
    deleteFree: "Nothing uses this category. Deleting it cannot be undone.",
    deleteInUse: (usage: string) =>
      `${usage} use this category. Pick where they go first: nothing is lost, they just move to the category you choose.`,
    moveTo: "Move them to",
    pickTarget: "Pick a category",
    deleteAndMove: "Move and delete",
    problem: {
      name_taken: "That name is already used here. Pick another one.",
      parent_other_kind: "A group holds one kind only. Spending, income and savings categories cannot mix.",
      has_children: "This group still holds categories. Move them out first.",
      in_use: "Transactions or rules still use this category. Move them first.",
      target_other_kind: "Pick a category of the same kind.",
    } as Record<string, string>,
    places: "Known places",
    placesEdit: "Edit",
    placesMore: (n: number) => `+${n} more`,
  },
  removeSync: {
    remove: "Remove from syncing",
    removeAll: "Remove all from syncing",
    title: (label: string) => `Remove ${label} from syncing?`,
    titleProvider: (name: string) => `Remove ${name} from syncing?`,
    body: "CoinLeak stops downloading it. Every transaction you already have stays and keeps counting in your totals, with your categories and notes. You can add it back any time.",
    bodyProvider: (n: number) =>
      `CoinLeak stops downloading its ${plural(n, "finance account", "finance accounts")}. Every transaction you already have stays and keeps counting in your totals, with your categories and notes. You can add them back any time.`,
    confirm: "Remove from syncing",
    cancel: "Keep syncing",
    done: (label: string) => `${label} no longer syncs`,
    doneBody: "Its transactions stay and keep counting.",
    removedTitle: "Removed from syncing",
    removedIntro: "These no longer sync. Their transactions stay and keep counting.",
    addBack: "Add back",
    addedBack: (label: string) => `${label} syncs again`,
  },

  // spec 13
  rulesV2: {
    sentence: {
      or: " or ",
      more: (n: number) => `${n} more`,
      amountUnset: "the amount is …",
    },
    editor: {
      joinLabel: "Conditions must",
      join: { all: "All match", any: "Any matches" },
      joinWord: { all: "and", any: "or" },
      addCondition: "Add a condition",
      kind: { text: "Text", account: "Account", amount: "Amount", direction: "Money in or out" },
      kindHint: {
        text: "The description or memo",
        account: "Only on one bank or card",
        amount: "Between two amounts",
        direction: "Money going out or coming in",
      },
      remove: "Remove this condition",
      valuesPlaceholder: "Type a name, then Enter",
      valuesMore: "Add another",
      valuesHint: "Any of these names fits. Press Enter or a comma after each.",
      removeValue: (v: string) => `Remove ${v}`,
      onAccount: "It's on",
      amountIs: "The amount is between",
      directionIs: "The money is",
      pattern: "Pattern",
      patternHint: "Text conditions can now match a Pattern: a regular expression, for experts.",
      needsAccount: "Choose an account.",
      needsAmount: "Type at least one amount.",
      suggested: "Suggested",
      suggestedHint: "From the transactions you picked. Add any that help.",
    },
    saved: (name: string) => `Saved “${name}”`,
    applied: (n: number) =>
      n === 0 ? "Fits no transactions yet. It sorts new ones after every sync." : `Applied to ${plural(n, "transaction", "transactions")}.`,
    applyNow: "Apply now",
    applyHint: "Run every rule over every transaction again",
    appliedAll: (n: number) =>
      n === 0 ? "Rules applied. Nothing needed changing." : `Rules applied. ${plural(n, "transaction", "transactions")} changed.`,
    appliedAllBody: (n: number) => `Rules sort ${plural(n, "transaction", "transactions")} in all.`,
    starters: {
      open: "Add starter lists",
      title: "Add starter lists",
      intro:
        "Lists of common Israeli shops, spelled the way banks print them. Each becomes an ordinary rule you can edit or delete.",
      names: {
        supermarkets: "Supermarkets",
        cafes: "Cafes",
        restaurants: "Restaurants and delivery",
        fuel: "Fuel",
        parking: "Parking",
        pharmacies: "Pharmacies",
        publicTransport: "Public transport",
        telecom: "Phone and internet",
        streaming: "Streaming",
        investments: "Investments and brokers",
        savings: "Savings, deposits and funds",
      } as Record<string, string>,
      fallbackName: "Starter list",
      into: (category: string) => `into ${category}`,
      sorts: (n: number) => (n === 0 ? "Sorts nothing yet" : `Sorts ${plural(n, "transaction", "transactions")}`),
      more: (n: number) => `+${n} more`,
      total: (n: number) => `Would sort ${plural(n, "transaction", "transactions")} you have now.`,
      nothing: "You already have every starter list, or their categories were renamed.",
      add: (n: number) => (n === 1 ? "Add 1 list" : `Add ${n} lists`),
      cancel: "Cancel",
      added: (n: number) => (n === 1 ? "Added 1 starter list" : `Added ${n} starter lists`),
      addedBody: (n: number) => `${plural(n, "transaction", "transactions")} changed. Edit or delete them like any rule.`,
      handSetNote: "Transactions you categorized by hand keep their category.",
    },
    knownPlaces: {
      add: (business: string, category: string) => `Add ${business} to known places of ${category}`,
      addHint: "Sorts it there from now on",
      added: (business: string, category: string) => `${business} is a known place of ${category}`,
      already: (business: string, category: string) => `${business} was already a known place of ${category}`,
      body: (n: number) =>
        n === 0 ? "Nothing else needed sorting." : `${plural(n, "transaction", "transactions")} sorted.`,
      offerYes: "Yes, always",
      offerRule: "Make a rule",
    },
  },

  // spec 17
  txTools: {
    filter: {
      categories: "Category",
      accounts: "Finance account",
      flow: "Kind",
      other: "Status",
      pending: "Pending",
      review: "Needs review",
      clearAll: "Clear all",
      remove: (what: string) => `Remove filter: ${what}`,
      noAccounts: "No accounts yet",
      search: (text: string) => `Search: ${text}`,
      // spec 62: the date and amount popovers.
      days: "Days",
      daysHint: "Only days inside the period shown. An empty field is no limit.",
      amount: "Amount",
      amountFrom: "From",
      amountTo: "To",
      amountHint: "Size of the amount, spent or received. Press Enter to apply.",
      amountBad: "Write an amount like 50 or 12.50.",
      amountOrder: "From is more than To.",
      apply: "Apply",
    },
    range: {
      between: (from: string, to: string) => `${from} to ${to}`,
      from: (from: string) => `From ${from}`,
      upTo: (to: string) => `Up to ${to}`,
    },
    flows: {
      spending: "Spending",
      income: "Income",
      savings: "Savings",
      ignored: "Ignored",
      card_bills: "Card bills",
    } as Record<string, string>,
    origin: {
      byRule: (name: string) => `Set by rule: ${name}`,
      bySomeRule: "Set by a rule",
      byYou: "Set by you",
      none: "No category yet",
      editRule: "Edit rule",
      showOnly: "Click to show only this category",
      change: "Change category",
    },
    closeOffer: "Close",
  },

  // spec 54 (F111)
  date: {
    placeholder: "dd-mm-yyyy",
    pick: "Pick a day from the calendar",
    notADay: "That day does not exist. Write it as dd-mm-yyyy, for example 05-12-2026.",
  },

  // spec 16
  period: {
    kinds: {
      month: "This month",
      last7: "Last 7 days",
      last30: "Last 30 days",
      last12: "Last 12 months",
      year: "This year",
      custom: "Custom",
    },
    choose: "Choose a period",
    previousYear: "Previous year",
    nextYear: "Next year",
    keysHint: "Use the left and right arrow keys to step",
    from: "From",
    to: "To",
    apply: "Show these days",
    customHint: "Any days you like, both included",
    fromAfterTo: "The first day is after the last day. Pick a first day on or before the last.",
    missingDay: "Pick both a first and a last day.",
    range: (from: string, to: string) => `${from} to ${to}`,
    todayHint: "Back to today",
    // How the period reads inside a sentence.
    thisMonth: "this month",
    thisYear: "this year",
    inWhen: (when: string) => `in ${when}`,
    lastDays: (n: number) => `the last ${n} days`,
    last12: "the last 12 months",
    fromTo: (from: string, to: string) => `from ${from} to ${to}`,
    daysBefore: (n: number) => `the ${n} days before`,
    monthsBefore: (n: number) => `the ${n} months before`,
    periodBefore: "the period before",
    thisPeriod: "This period",
  },
  periodHome: {
    soFar: (when: string) => `so far ${when}.`,
    tail: (when: string) => `${when}.`,
    nothingYet: (when: string) => `Nothing spent yet ${when}.`,
    nothing: (when: string) => `No spending ${when}.`,
    vsSamePoint: (before: string) => ` than by this point in ${before}.`,
    rangeLine: (range: string) => `Looking at ${range}`,
    overspent: (amount: string) => `You spent ${amount} more than you earned.`,
    overspentSoFar: (amount: string) => `So far you've spent ${amount} more than you earned.`,
    savingsBeyondIncome: (amount: string) =>
      `You moved ${amount} more to savings than was left after spending: money from earlier months, not spending.`,
    spentWhen: (when: string) => `Spent ${when}`,
    curveTitle: "Spending as it adds up",
    curvesTitle: "Spending by category as it adds up",
    byBucket: (when: string, before: string) => `by ${when} in ${before}`,
    noIncome: "No income in this period",
    donutOther: (n: number) => `${n} smaller categories`,
    donutHint: "Point at a slice or a name",
    trendTitle: "Month by month",
    trendAll: "All spending",
    trendPick: "Choose categories",
    trendBack: "Back",
    trendBackHint: "Back one level",
    trendFilterHint: "Click a color to look inside it or show it alone, again to go back to all spending",
    trendPickHint: "Click a color or name to look inside it or show it alone",
    trendEmptyOne: "No spending in these categories in these months.",
    flowBeyond: "Spent beyond income",
    flowFromSavings: "Back from savings",
    flowGroupHint: "Click a group to open it",
    flowBack: "Back to all money",
    flowGroupTitle: (name: string) => `Inside ${name}`,
    flowGroupEmpty: "Nothing spent here on balance in this period.",
    flowShareOfGroup: (name: string) => `of ${name}`,
  },

  syncLive: {
    working: (provider: string) => `Syncing ${provider}`,
    keepOpen: "Keep the bank window open. CoinLeak is downloading; this can take a minute or two.",
    elapsed: (time: string) => `Running for ${time}`,
    button: (provider: string, stage: string) => `${provider}: ${stage}`,
  },

  // spec 63
  syncAll: {
    button: "Sync all",
    hint: "Opens a separate bank window for each one, all at the same time.",
    running: (n: number) => `Syncing ${n}`,
    waiting: (n: number) => `${n} waiting for login`,
    loginTitle: "Log in to each bank in the windows that just opened",
    keepOpen: "Keep the bank windows open until each one is done. They can be behind each other.",
  },

  // spec 22
  left: {
    title: "Left this month",
    perDay: (left: string, days: number, perDay: string) =>
      `${left} left for ${days === 1 ? "1 day" : `${days} days`}: about ${perDay} a day.`,
    nothing: (days: number) => `Nothing left for the ${days === 1 ? "last day" : `${days} days to go`}.`,
    over: (amount: string) => `You spent ${amount} more than came in this month.`,
    noIncome: "No income this month yet.",
    soFar: (income: string, spent: string, saved: string | null) =>
      `Came in ${income} · spent ${spent}${saved ? ` · moved to savings ${saved}` : ""}, this month so far.`,
    hint: "Income minus spending, this calendar month, whatever period Home shows. Money moved to savings is shown but not taken off. Card bills are counted once. Days left include today.",
  },

  // spec 20
  selectAll: {
    all: "Select all",
    allShown: (n: number) => `Select all ${plural(n, "transaction", "transactions")}`,
    clear: "Clear the selection",
    day: (day: string) => `Select every transaction on ${day}`,
  },
  note: {
    add: "Add note",
    edit: "Edit note",
    hint: "Only you see it. Search finds it.",
    button: "Note",
    placeholder: "Write a note",
    save: "Save",
    clear: "Clear",
    cancel: "Cancel",
    saved: "Note saved",
    cleared: "Note cleared",
    tooLong: (max: number) => `At most ${max} characters`,
  },
  // spec 65: shared expenses from Splitwise
  shared: {
    title: "Shared expenses",
    body: "Drop a Splitwise export here to count only your share.",
    drop: "Drop the file to read it",
    howTo: "On the Splitwise website, open a group, then its settings, and choose Export as spreadsheet.",
    choose: "Choose file",
    importTitle: "Import from Splitwise",
    importBody: "Nothing is saved until you press Import. The file stays on this computer.",
    whoAreYou: "Which one is you?",
    groupName: "Group name",
    groupKnown: "You imported this group before. It will be updated.",
    groupNew: "A new group. To update one you already have, use its exact name.",
    startDate: "Count expenses from",
    startDateHint: "There are no bank transactions here yet, so choose the first day to count.",
    rates: "Exchange rates",
    ratesHint:
      "Only for what others paid: your own purchases already have shekels. Left empty, CoinLeak uses your card purchases in that currency. With none, those expenses wait and count as nothing.",
    rateFrom: (currency: string) => `1 ${currency} =`,
    rateTo: "shekels",
    rateAuto: "from your own purchases",
    rateSaved: (currency: string) => `${currency} rate saved`,
    categories: "Categories",
    categoriesHint: "Where each Splitwise category goes. CoinLeak remembers your choices, and your rules still come first.",
    fallback: "Shared expenses",
    previewWaiting: "Choose who you are to see what will be added.",
    preview: {
      main: (added: number, changed: number, removed: number, same: number) =>
        [`${added.toLocaleString("en-IL")} new`, changed > 0 && `${changed} changed`, removed > 0 && `${removed} no longer in the group`, same > 0 && `${same} already here`]
          .filter((part) => part !== false)
          .join(", "),
      beforeStart: (n: number, day: string) => `Left out: ${n} from before ${day}, where your history here starts.`,
      notInvolving: (n: number) => `Left out: ${n} with nothing owed by or to you.`,
      waiting: (n: number) => `Waiting for an exchange rate: ${n}.`,
      otherGroup: "Nothing in this file matches the group you have under this name. If it is another group, give it another name.",
    },
    import: "Import",
    cancel: "Cancel",
    imported: (group: string) => `Imported ${group}`,
    importedBody: (added: number, changed: number, removed: number, matched: number, asking: number) =>
      [
        `${added} new, ${changed} changed, ${removed} removed.`,
        matched > 0 && `${plural(matched, "payment", "payments")} of yours matched.`,
        asking > 0 && `${asking} to match in Needs review.`,
      ]
        .filter((part) => part !== false)
        .join(" "),
    groupLine: (rows: number, when: string) => `${plural(rows, "transaction", "transactions")} · Imported ${when}`,
    matchLine: (matched: number, asking: number) =>
      `You paid ${matched + asking}: ${matched} matched${asking > 0 ? `, ${asking} to match in Needs review` : ""}`,
    balance: (balance: number, amount: string) => (balance > 0 ? `You are owed ${amount}` : balance < 0 ? `You owe ${amount}` : `Settled in ${amount.replace(/[\d.,\s]/g, "")}`),
    waiting: (n: number) => (n === 1 ? "1 waits for this rate" : `${n} wait for this rate`),
    settleHint:
      "What you paid is matched to its bank, card or cash transaction, which then counts as your share. What others paid is added. Settle-ups count as neither spending nor income.",
    remove: "Remove",
    removeTitle: (group: string) => `Remove ${group}?`,
    removeBody: (rows: number) =>
      `This deletes its ${plural(rows, "transaction", "transactions")} from CoinLeak, with your notes and categories on them, and undoes its matches. Your totals go back to what your bank shows. Splitwise itself does not change.`,
    removeConfirm: "Remove",
    removed: (group: string) => `Removed ${group}`,
    // On a row in Transactions.
    share: (part: string, cost: string) => `Your share: ${part} of ${cost}`,
    // The user may have paid only a part of the whole bill.
    severalPaid: (cost: string) => `You and others paid ${cost}`,
    shareOf: (whole: string) => `your share of ${whole}`,
    matchedSettleUp: (group: string) => `Settle-up in ${group}`,
    matchedHint: (group: string, day: string) => `Matched to ${group} on Splitwise, ${day}. Undo it in the row's menu.`,
    settleUp: "Settle-up, not counted",
    settleUpHint: "It pays off a debt in the group. The expenses behind it are already counted, so this is neither spending nor income.",
    waitingColumn: "Not counted yet",
    waitingHint: "Tell CoinLeak which payment this was, and it counts as your share.",
    askTitle: "Which payment was this?",
    askBody: "Splitwise says you paid it. Once matched, that payment counts as your share only.",
    choosePayment: "Choose payment",
    notHere: "Not in CoinLeak",
    notHereHint: "Count your share here",
    findPayment: "Choose its payment",
    findPaymentHint: "The bank, card or cash transaction it was",
    unmatch: "Undo Splitwise match",
    unmatchHint: "Count the whole amount again",
    paymentTitle: (what: string) => `Which payment was ${what}?`,
    paymentBody: (day: string) => `The likeliest are first. From around ${day}.`,
    noPayments: "No transaction from around then can be it.",
    matchedToast: "Matched",
    unmatchedToast: "Match undone",
    ownToast: "Your share counts here now",
    needsRate: "Needs an exchange rate",
    needsRateHint: "Set this currency's rate under Shared expenses, on the Finance accounts page. Until then it counts as nothing.",
    goneChip: "No longer in the group",
    goneHint: "The last file you imported does not have this expense any more. It is not counted.",
    goneTitle: "This expense left the Splitwise group.",
    failed: {
      read: "Failed to read the file.",
      tooBig: "This file is too big to be a Splitwise export.",
      import: "Failed to import the group.",
      rate: "Failed to save the rate.",
      remove: "Failed to remove the group.",
    },
  },

  cash: {
    wallet: "Cash wallet",
    add: "Add cash",
    addHint: "Record money that never went through a bank",
    addTitle: "Add a cash transaction",
    editTitle: "Edit cash transaction",
    edit: "Edit",
    body: "It goes into your cash wallet and counts like any other transaction.",
    date: "Date",
    amount: "Amount in shekels",
    out: "Spending",
    in: "Income",
    neither: "Neither",
    neitherHint: "Money moved between your own pockets, for example cash put into savings: not spending, not income",
    neitherNeedsCategory: "Pick a \"Between my pockets\" category, so this is not counted as spending.",
    kindLabel: "What is it?",
    showIt: "Show it",
    description: "Description",
    descriptionPlaceholder: "For example: Falafel at the market",
    category: "Category",
    categoryOptional: "Choose a category (optional)",
    categoryRequired: "Choose a category",
    note: "Note (optional)",
    save: "Save",
    cancel: "Cancel",
    added: "Added to your cash wallet",
    updated: "Saved",
    chip: "Cash",
    chipTitle: "Typed in by you, in your cash wallet",
    movedColumn: "Moved to cash wallet",
    movedChip: "To cash wallet",
    movedTitle: "Cash for your wallet, not counted",
    movedHint:
      "Cash taken out of the bank goes into your cash wallet. What you spend from it is counted there, so this withdrawal is not counted twice.",
    countItHint: "Count this withdrawal itself as spending.",
    letDecideHint: "Treat cash withdrawals as moves into the wallet, automatically.",
    accountsTitle: "Cash wallet",
    accountsBody: "Cash you spend or get, typed in by hand. It never syncs.",
    accountsRows: (n: number) => (n === 0 ? "No cash transactions yet" : plural(n, "cash transaction", "cash transactions")),
    accountsEmpty: "Use Add cash on Transactions to start one. Cash withdrawals from your bank then count as moves into it.",
  },

  // spec 21
  find: {
    clear: "Clear search",
    noMatchTitle: "No matches",
    noMatchBody: (query: string) => `Nothing here matches “${query}”.`,
    elsewhere: (n: number, where: string) => `${plural(n, "match", "matches")} in ${where}`,
    categoriesPlaceholder: "Search categories and places",
    rulesPlaceholder: "Search rules",
    rulesShown: (n: number, total: number) => `${n} of ${total} rules`,
    dragOff: "Reordering is off while you search. Clear the search to drag rules.",
    foundIn: "Found:",
  },
  ruleOrder: {
    header: "Checked from the top. When two rules fit a transaction, the higher one wins.",
    place: (n: number) => `Rule ${n}`,
    moved: (place: number) => `Rule moved to position ${place}`,
    runsBefore: (name: string) => `It now runs before ${name}.`,
    runsLast: "It now runs last.",
  },

  // spec 24
  balance: {
    asOf: (when: string) => `as of ${when}`,
    matches: (n: number, since: string) =>
      n === 1
        ? `Adds up: the one transaction since ${since} matches the bank's balance.`
        : `Adds up: the ${plural(n, "transaction", "transactions")} since ${since} match the bank's balance.`,
    nothingMoved: (since: string) => `Adds up: no transactions since ${since}, and the bank's balance did not move.`,
    gap: (amount: string, since: string, more: boolean) =>
      `Doesn't add up: the bank's balance is ${amount} ${more ? "higher" : "lower"} than CoinLeak's transactions since ${since} explain.`,
    showRows: "Show those transactions",
    why: "Why can this happen?",
    whyReasons: [
      "A transaction was still pending in CoinLeak when the bank already counted it.",
      "A transaction was deleted from the Trash for good, so CoinLeak no longer has it.",
      "The bank booked a transaction late, dated before the last sync.",
    ],
    whyNote: "CoinLeak never adds, hides or changes a transaction to make the numbers match.",
    syncAgain: "Sync again to check the balance.",
  },

  // spec 23
  syncRange: {
    title: "How far back to sync",
    hint: "A sync downloads this much history from each bank. Rows you already have stay either way.",
    label: "How far back",
    max: "As far as each bank allows",
    fromDay: "From a date",
    dayLabel: "Start date",
    limits: "What each bank allows",
    duration: (months: number) =>
      months >= 24 && months % 12 === 0 ? `${months / 12} years` : months === 1 ? "1 month" : `${months} months`,
    earlierNote: "A bank that does not go back this far starts at its own limit.",
    downloadsFrom: (day: string) => `Downloads from ${day}`,
    failed: "Failed to save how far back to sync.",
  },
  danger: {
    title: "Danger zone",
    hint: "Delete what CoinLeak keeps on this computer.",
    allTitle: "Delete all CoinLeak data on this computer",
    allBody: "Working copies, the list of recent files and logs. Your .coinleak files elsewhere are not touched.",
    allButton: "Delete data",
    confirmAllTitle: "Delete all CoinLeak data?",
    goesAll:
      "Everything in CoinLeak's data folder: working copies, the list of recent files, logs and any old profiles. Your .coinleak files elsewhere are not touched.",
    noUndo: "This cannot be undone.",
    disk:
      "SSDs and some file systems can keep old copies of deleted files where no app can reach them. Disk encryption (offered when installing Fedora, or BitLocker on Windows) is what protects against that.",
    typeWord: "DELETE",
    typeLabel: (word: string) => `Type ${word} to confirm`,
    cancel: "Cancel",
    confirm: "Delete for good",
    failed: "Failed to delete the data.",
  },

  // spec 27
  budgets: {
    title: "Budgets",
    periodLabel: "Budget period",
    month: "This month",
    week: "This week",
    of: (spent: string, budget: string) => `${spent} of ${budget}`,
    over: (amount: string) => `${amount} over`,
    percent: (p: number) => `${p}%`,
    empty: "Set a monthly budget on any category",
    open: (name: string) => `Open ${name}'s transactions for this period`,
    fieldLabel: (name: string) => `Monthly budget for ${name}`,
    fieldPlaceholder: "No budget",
    perMonth: "a month",
    perWeek: (amount: string) => `≈ ${amount} a week`,
    invalid: "Type an amount above ₪0",
    saveFailed: "Failed to save the budget.",
  },

  // spec 26
  average: {
    line: (amount: string) => `Avg ${amount}`,
    months: (count: number, first: string, last: string) => `Average of ${count} full months, ${first} to ${last}`,
    none: "Not enough history for an average yet",
    compareLabel: "Compare with",
    lastMonth: "Last month",
    averageMonth: "Average month",
    byDay: (day: number) => `Average month by day ${day}`,
  },
  curvePick: {
    top: "Top 5",
    pick: "Choose categories",
    empty: "No spending in the chosen categories to draw yet.",
  },

  // spec 30
  net: {
    title: "Saved or overspent",
    empty: "No months with money in or out yet.",
    income: "Income",
    spending: "Spending",
    saved: "Saved",
    overspent: "Overspent",
    even: "Even",
    soFar: (month: string) => `${month}, so far`,
    toSavings: (amount: string) => `${amount} moved to savings (not counted)`,
    fromSavings: (amount: string) => `${amount} taken from savings`,
    hint: "Income minus spending each calendar month. Card bills count once; money moved to savings is not counted.",
    clickHint: "Click to see this month's transactions.",
  },

  // spec 32
  quickSync: {
    everything: "Download everything again",
    everythingTitle: (day: string) => `Slower: downloads everything from ${day} again. A normal sync gets only recent months.`,
    lastMonths: (months: number) => (months === 1 ? "Getting the last month" : `Getting the last ${months} months`),
    allowed: "Getting everything the bank allows (slower)",
    fromDay: (day: string) => `Getting everything from ${day} (slower)`,
    earlierHint:
      "A normal sync gets only recent months. To bring in an earlier start, use Download everything again on the Finance accounts page.",
  },

  // spec 31
  keys: {
    title: "Keyboard shortcuts",
    intro: "Letters work when you are not typing in a box and no window is open.",
    link: "Keyboard shortcuts",
    close: "Close",
    groups: {
      anywhere: "Anywhere",
      transactions: "Transactions",
      dialogs: "In a dialog",
      // spec 40 A
      budgets: "Budgets on Categories",
    } as Record<string, string>,
    goTo: (page: string) => `Go to ${page}`,
    okLine: (key: string) => `OK, when it is not greyed out; ${key} for delete`,
    does: {
      help: "Show this list",
      // spec 56
      fileOpen: "Open a CoinLeak file",
      fileNew: "Start a new file",
      fileSaveCopy: "Save a copy of the file",
      // spec 54
      addCash: "Add cash (on the day of the focused row)",
      update: "Update CoinLeak (when an update is available)",
      syncPanel: "Open the Sync panel; Enter then starts Sync all",
      find: "Search",
      selectAll: "Select every transaction shown",
      clearSelection: "Clear the selection",
      rangeClick: "Select every row from the last one clicked",
      toggleClick: "Add or remove one row",
      dialogSubmit: "OK, also from a text box or to delete",
      dialogCancel: "Cancel",
      // spec 40 A
      budgetMove: "Move between budget boxes",
      budgetSave: "Save the budget",
      budgetRevert: "Put the saved amount back",
      budgetRaise: "Budget does not fit: raise",
      budgetCancel: "Budget does not fit: cancel",
    } as Record<string, string>,
  },
  listHeader: {
    date: "Date",
    description: "Description",
    category: "Category",
    account: "Account",
    amount: "Amount",
    sortBy: (order: string) => `Sort: ${order}`,
    toolbar: "Sort and filter columns",
    // spec 62: the funnel next to each header.
    filterBy: (column: string) => `Filter by ${column.toLowerCase()}`,
    filterOn: "on",
    order: {
      date: "Newest first",
      date_asc: "Oldest first",
      amount_desc: "Largest amount first",
      amount_asc: "Smallest amount first",
      name: "A to Z",
      name_desc: "Z to A",
      category: "Category A to Z",
      category_desc: "Category Z to A",
    } as Record<string, string>,
  },

  // spec 35
  ruleTicks: {
    count: (ticked: number, shown: number) =>
      `Changes ${ticked.toLocaleString("en-IL")} of ${plural(shown, "transaction", "transactions")}`,
    all: "Tick or untick every listed transaction",
    row: (description: string, date: string) => `${description}, ${date}`,
    listLabel: "Transactions this rule fits",
    setByYou: "Set by you",
    handSet: (n: number) =>
      n === 1
        ? "1 ticked transaction is one you categorized by hand. Saving moves it to this rule's category."
        : `${n.toLocaleString("en-IL")} ticked transactions are ones you categorized by hand. Saving moves them to this rule's category.`,
    hint: "Unticked rows keep their category, and this rule leaves them alone from now on.",
    more: (n: number) => `Plus ${plural(n, "older match", "older matches")}, not listed here.`,
    // Wave 14 review: rows the rule would not change show a label instead of a box.
    alreadyHere: "Already here",
    alreadyHereHint: "You put it in this category or one inside it, so this rule leaves it as it is.",
    higherRule: "Higher rule",
    higherRuleHint: "A rule higher in the list decides it, so this rule leaves it as it is.",
  },

  // spec 34
  nested: {
    intro: "Your categories, up to three levels deep. Amounts include everything inside and are for",
    parent: "Inside",
    parentHint: "Categories go up to three levels deep",
    noRoom: "It holds categories three levels deep, so it stays at the top level.",
    addIn: (name: string) => `Add a category inside ${name}`,
    moveIntro: "Pick where it goes. Everything inside it comes along, with its transactions and rules.",
    moveNowhere: "Nothing else has room for it: with what it holds it would go past three levels.",
    hasChildren: "This category still holds others. Move them out first.",
    problem: {
      too_deep: "Categories go three levels deep at most. Pick a place higher up.",
      parent_is_descendant: "A category cannot go inside itself or one of its own.",
      parent_other_kind: "Spending, income and savings categories cannot mix.",
      has_children: "This category still holds others. Move them out first.",
    } as Record<string, string>,
    otherIn: (name: string) => `Other in ${name}`,
    flowUp: (name: string) => `Back to ${name}`,
  },

  // spec 36
  listKeys: {
    groups: { lists: "In lists", rows: "Transactions and Trash", trash: "Trash", charts: "Home charts" } as Record<string, string>,
    does: {
      listMove: "Move within a list or a grid",
      listJump: "First or last in the list",
      listTab: "On to the next list or box",
      recentRemove: "Remove a file from the recent list",
      rowToggle: "Select or clear this row",
      rowExtend: "Also select the row above or below",
      deleteRows: "Move to Trash (the selection, or this row)",
      ignoreRows: "Ignore, or count again",
      paidWith: "Paid with, for the selected rows (opens the list of ways to pay)",
      pickerNew: "In a category picker, type a new name and press Enter to make it",
      rowMenu: "Open the row's menu",
      deleteForGood: "Delete for good (asks first)",
      chartMonth: "Month by month: pick a month (J jumps to its transactions)",
      chooserTick: "Category chooser: tick or untick",
      chooserApply: "Category chooser: apply",
      chooserRemove: "Category chooser: remove the focused chip",
      // spec 45 A
      flowNames: "Where the money went: pick a name (Enter or Space opens it one level down)",
      // spec 48 A
      chartJump: "Home charts: jump to the transactions of the name or month you are on",
      chartBack: "Home charts: back one level",
    } as Record<string, string>,
  },
  trashSelect: {
    selectAll: (n: number) => `Select all ${plural(n, "transaction", "transactions")} in trash`,
    deleteSelected: (n: number) => `Delete ${n} for good`,
    keep: (n: number) => (n === 1 ? "Keep it" : "Keep them"),
    deleteTitle: (n: number) => (n === 1 ? "Delete this transaction for good?" : `Delete these ${n} transactions for good?`),
    deleteBody: (n: number) =>
      `This deletes ${plural(n, "transaction", "transactions")} for good. A later sync will not bring ${n === 1 ? "it" : "them"} back. The rest of the trash stays.`,
  },

  // spec 38
  chooser: {
    search: "Search categories",
    noMatch: "No category matches",
    apply: "Apply",
    count: (n: number) => `${n} categories`,
    limit: (max: number) => `Up to ${max} categories at once`,
    keys: "Space ticks, Enter applies",
    /** "Groceries", "Groceries and Coffee", "Groceries, Coffee and Fuel", "Groceries and 4 more". */
    names: (names: string[]) =>
      names.length <= 1
        ? (names[0] ?? "")
        : names.length <= 3
          ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
          : `${names[0]} and ${names.length - 1} more`,
  },
  trendClick: {
    barsLabel: "Months. Left and Right pick a month, J jumps to its transactions.",
    legendLabel: "Categories in the chart",
  },

  // spec 37
  plan: {
    totalLabel: "Monthly total",
    totalField: "Total budget for a month",
    totalPlaceholder: "No total",
    averageIncome: (months: string, amount: string) => `Average income, ${months}: ${amount}`,
    averageSpending: (amount: string) => `Average spending: ${amount}`,
    monthSpan: (from: string, to: string) => (from === to ? from : `${from} to ${to}`),
    noHistory: "No full month of history yet, so no average income to compare with.",
    useThis: "Use this",
    useThisLabel: (amount: string) => `Put ${amount} in the total box`,
    set: (percent: number, left: string) => `${percent}% set · ${left} left to split`,
    overSplit: (percent: number, over: string) => `${percent}% set · ${over} more than the total`,
    splitOnly: (split: string) => `${split} split across categories`,
    noTotal: "Set a total to see how much is left to split.",
    usually: (amount: string) => `Usually ${amount}`,
    leftInside: (amount: string) => `${amount} left inside`,
    allSplit: "All split",
    budgetedInside: (amount: string) => `${amount} budgeted inside`,
    overInside: (amount: string) => `${amount} more inside than this budget`,
    roomLeft: (name: string, amount: string, child: string) => `${name} has ${amount} left for ${child}.`,
    roomNone: (name: string, child: string) => `${name} has nothing left for ${child}.`,
    theTotal: "the total",
    theTotalStart: "The total",
    raiseOne: (name: string, amount: string) => `Raise ${name} to ${amount} too?`,
    raiseItem: (name: string, amount: string) => `${name} to ${amount}`,
    alsoRaises: (list: string) => `That also raises ${list}.`,
    raiseBoth: "Raise both",
    raiseAll: "Raise all",
    cancel: "Cancel",
    offerLabel: "The budget does not fit",
    underChildren: (amount: string) => `The budgets inside add up to ${amount}. Lower them first, or keep this budget.`,
    underSplit: (amount: string) => `Your category budgets add up to ${amount}. The total cannot be less.`,
    saveFailed: "Failed to save the budget.",
    keysHint: "Each box saves on Enter or when you leave it. ↑ ↓ move between boxes, Esc puts the saved amount back.",
    // On Home
    cardLink: "Plan budgets",
  },

  // spec 40 B
  chooserChips: {
    selected: "Selected",
    clear: "Clear all",
    remove: (name: string) => `Remove ${name}`,
    nothing: (shows: string) => `Nothing ticked, so the chart shows: ${shows}`,
  },

  // spec 39, spec 46 A
  backup: {
    title: "Backup and export",
    hint: "The same actions as the File menu at the bottom of the sidebar.",
    copyTitle: "Save a copy",
    copyBody: (name: string) =>
      `One file with everything in ${name}: transactions, categories, rules, notes, budgets, accounts and settings. CoinLeak keeps working on the open file.`,
    csvTitle: "Export transactions (CSV)",
    csvBody: "For Excel or another spreadsheet. A CSV is not a backup: it cannot bring rules, notes or budgets back.",
    csvButton: "Export CSV",
    plainTitle: "CoinLeak files are not encrypted",
    exported: (n: number) => `Exported ${plural(n, "transaction", "transactions")}`,
    showInFolder: "Show in folder",
    showInFolderFailed: "Could not open the folder.",
    failedCsv: "Failed to export the transactions.",
  },

  // spec 56: CoinLeak files
  file: {
    startNew: "Start new...",
    open: "Open...",
    openRecent: "Open recent...",
    saveCopy: "Save a copy...",
    exportCsv: "Export transactions as CSV...",
    showInFolder: "Show in folder",
    menuLabel: (name: string) => `File menu: ${name}`,
    demoName: "Demo: made-up numbers",
    demoHint: "Sync is off. Save a copy to keep it.",
    demoCopy: "the demo",
    syncOff: "Demo: made-up numbers. Sync is off in the demo.",
    saved: "Saved",
    saving: "Saving…",
    notSaved: "Not saved yet. CoinLeak keeps trying.",
    changed: "Changed on another computer",
    safety:
      "Anyone who can open this file can read your transactions. A synced folder puts it on that service's servers too.",
    copySaved: (n: number) => `Saved a copy with ${plural(n, "transaction", "transactions")}`,
    updated: "Updated from another computer",
    keptCopy: (name: string) => `This computer's version was saved as ${name}`,
    cancel: "Cancel",
    close: "Close",
    start: {
      title: "CoinLeak",
      body: "Open your CoinLeak file, or start a new one.",
      startNew: "Start new...",
      open: "Open...",
      demo: "Try the demo",
      recent: "Recent",
      tip: "To use a file on several computers, keep it in a folder your sync tool keeps in step.",
    },
    recent: {
      title: "Open recent",
      empty: "No files opened yet.",
      notFound: "Not found",
      remove: (name: string) => `Remove ${name} from the list`,
      hint: "Delete removes a file from this list. The file itself stays.",
    },
    newFile: {
      title: (name: string) => `Start "${name}"`,
      ways: {
        empty: { label: "Empty", hint: "Nothing in it yet." },
        file: { label: "From another file", hint: "Take over its transactions, categories or rules." },
        demo: { label: "Demo data", hint: "Made-up money, to try things on." },
      },
    },
    conflict: {
      title: "This file was changed on another computer.",
      body: "Nothing was overwritten, and sync waits until you choose. Using the other version first saves this computer's as a copy next to the file.",
      theirs: "Use the other computer's version",
      mine: "Keep this computer's version",
    },
    // spec 57: profiles from before, saved where the user chooses
    savedAs: (name: string) => `Saved as ${name}`,
    old: {
      title: "Your data from before",
      body: "Save it as a CoinLeak file and choose the folder. It stays here, untouched, until you do.",
      menu: "Your data from before...",
      save: "Save as a file...",
      saveLabel: (name: string) => `Save as a file...: ${name}`,
      transactions: (n: number) => plural(n, "transaction", "transactions"),
      unreadable: "Its transactions cannot be counted",
      back: (name: string) => `Back to ${name}`,
    },
    failed: {
      saveOld: "Failed to save your data as a file.",
      open: "Failed to open the file.",
      startNew: "Failed to start the new file.",
      demo: "Failed to open the demo.",
      saveCopy: "Failed to save a copy.",
      resolve: "Failed to do that.",
      recent: "Failed to change the list.",
    },
  },

  // spec 40 A
  catBudgets: {
    intro: "Budgets stay the same every month.",
    nowOver: (name: string, amount: string) => `${name}'s budgets are now ${amount} over`,
    totalOver: (amount: string) => `Your category budgets are now ${amount} over the total`,
  },

  // spec 41 B, spec 46 A, spec 56: a new file from another one
  restoreChoice: {
    title: "What to bring over",
    parts: {
      transactions: { label: "Transactions", hint: "With their accounts, notes and balances" },
      categories: { label: "Categories", hint: "Budgets included" },
      rules: { label: "Rules", hint: "With their exceptions" },
    },
    locked: "Stays ticked with Rules: rules sort into your categories",
    without:
      "Without Categories you get the default ones. A transaction keeps its category if a default has the same name.",
    cancel: "Cancel",
    next: "Continue",
    done: (brought: { transactions: number | null; rules: number | null; categories: boolean }) => {
      const parts = [
        brought.transactions === null ? null : plural(brought.transactions, "transaction", "transactions"),
        brought.categories ? "categories and budgets" : null,
        brought.rules === null ? null : plural(brought.rules, "rule", "rules"),
      ];
      return `Brought over: ${parts.filter((p) => p !== null).join(", ")}`;
    },
    uncategorized: (n: number) => `${plural(n, "transaction arrives", "transactions arrive")} uncategorized.`,
    syncOnce: "Sync once to log in to your banks on this computer.",
  },

  // spec 41 A
  ruleHints: {
    overrides: (names: string[], n: number) =>
      `Overrides ${names.length === 1 ? names[0] : `${names.length} rules`} on ${plural(n, "row", "rows")}`,
    decides: (names: string[], n: number) =>
      names.length === 1 ? `${names[0]} decides ${n} of these rows` : `${names.length} rules decide ${n} of these rows`,
    decidesCounting: (names: string[], n: number) =>
      names.length === 1
        ? `${names[0]} decides whether ${n} of these rows count`
        : `${names.length} rules decide whether ${n} of these rows count`,
    moreOverridden: (n: number) => `And ${plural(n, "more rule", "more rules")}`,
    setByYouHint: "You ignored it or counted it again by hand, so this rule leaves it as it is.",
  },

  // spec 51: in-app updates
  update: {
    available: (version: string) => `Update to ${version}`,
    downloading: (percent: number) => `Downloading ${percent}%`,
    restart: "Restart to update",
    failed: "Could not get the update.",
  },

  // spec 42 A
  about: {
    title: "About CoinLeak",
    version: (version: string) => `Version ${version}`,
    updates: "Check for updates",
    updatesHint: "Download the newest version and run it. Your data stays.",
    testBuild: (commit: string | null) =>
      `A test build${commit ? ` from commit ${commit}` : ""}. It never updates itself: update it with git pull, then build again.`,
    // spec 60: a Mac release build is one the install script made
    macBuild: "Built on this Mac. To update, run the install command again.",
    macCommand: "curl -fsSL https://raw.githubusercontent.com/matanyaw9/CoinLeak/main/scripts/install-mac.sh | bash",
    macCopy: "Copy",
    macCopied: "Copied",
    macSelected: "Command selected. Press Cmd+C to copy it.",
    // spec 51
    autoCheck: "Check for updates automatically",
    autoCheckHint: "Looks on GitHub a few seconds after start and every 4 hours. Nothing downloads or installs until you click Update.",
    checking: "Checking for updates…",
    upToDate: "CoinLeak is up to date",
    newVersion: (version: string) => `Version ${version} is ready to download`,
    checkFailed: "Could not check for updates",
    allVersions: "All versions",
    feedback: "Report a bug or an idea",
    feedbackHint: "Opens a new issue on GitHub in your browser. Nothing from the app is sent.",
    star: "Star CoinLeak on GitHub",
    license: "CoinLeak is free and open source (MIT).",
    failed: "Failed to open the page.",
    // spec 47
    report: "Troubleshooting report",
    reportHint: "Lists the version, your system, counts and the last events, with no transactions, amounts or names. You read it first. CoinLeak never sends it.",
  },

  // spec 42 B
  chooserOwnRows: {
    notCounted: (name: string) => `${name}'s own rows are not counted`,
  },

  // spec 48 A: one click rule in every Home chart that shows categories.
  chartJump: {
    button: "Jump to transactions",
    /** The hint under a tooltip: what a click does. */
    open: (name: string) => `Click to look inside ${name}`,
    all: "Click to go back to all categories",
    only: (name: string) => `Click to show only ${name}`,
    back: "Back",
    backHint: "Back one level",
    insideTitle: (name: string) => `Inside ${name}`,
  },

  // spec 43 A
  showAll: {
    button: "Show all",
    flowHint: "Back to all money",
  },

  // spec 44 D
  deleteBudget: {
    goes: (amount: string) => `Its ${amount} budget goes too.`,
    /** When the budgets could not be read: say it in general rather than nothing. */
    maybe: "If it has a budget, that goes too.",
  },

  // spec 44 B
  moneyBack: {
    /** After the amount: "₪300 back". */
    word: "back",
  },

  // spec 47 (F101)
  report: {
    title: "Troubleshooting report",
    intro: "This is everything in the report.",
    loading: "Preparing the report…",
    failed: "Failed to prepare the report.",
    copy: "Copy",
    copied: "Copied",
    copyFailed: "Failed to copy the report.",
    save: "Save as file",
    saved: (name: string) => `Saved ${name}`,
    saveFailed: "Failed to save the report.",
    close: "Close",
    boxLabel: "The troubleshooting report, in full",
    groups: { settings: "Troubleshooting report" } as Record<string, string>,
    does: {
      reportRead: "Move to the report text, then to its buttons",
      reportClose: "Close the report",
    } as Record<string, string>,
  },

  // spec 58: install and uninstall
  install: {
    title: "Install CoinLeak?",
    bodyStart: "CoinLeak moves to your Applications folder (",
    folder: "~/Applications",
    bodyEnd: ") and appears in your app launcher. Double-clicking a .coinleak file opens it. Nothing outside your home folder changes.",
    install: "Install",
    notNow: "Not now",
    done: "CoinLeak is installed",
    failed: "Failed to install CoinLeak.",
    problems: {
      target_taken: "There is already a CoinLeak.AppImage in ~/Applications that CoinLeak did not put there. Rename or delete it, then try again.",
      outside_home: "Your launcher folder (XDG_DATA_HOME) is outside your home folder, so nothing was changed.",
    },
    section: "Install and uninstall",
    installed: "Installed in ~/Applications, in your app launcher.",
    notInstalled: "Not installed: CoinLeak is not in your app launcher.",
    uninstallButton: "Uninstall CoinLeak...",
    devStart: "This is the dev checkout. ",
    devCommand: "npm run desktop:uninstall",
    devEnd: " removes its launcher entry.",
    windowsHint: "Uses Windows' own uninstaller. Your .coinleak files stay.",
    windowsBody: "Windows' uninstaller opens and CoinLeak closes. Your .coinleak files stay where you saved them.",
    confirmTitle: "Uninstall CoinLeak?",
    removes: "This removes:",
    groups: { app: "The app", entry: "The launcher entry", icons: "The icons", fileType: "The .coinleak file type" },
    filesStay: "Your CoinLeak files stay where you saved them.",
    deleteData: "Also delete CoinLeak's settings and working copies",
    unsaved: "Some changes have not reached their file yet. Open that file so it can save, or leave the box unticked.",
    confirm: "Uninstall",
    cancel: "Cancel",
    uninstallFailed: "Failed to uninstall CoinLeak.",
  },
};

export type Strings = typeof s;
