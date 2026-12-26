// Transactions: the chosen period's rows grouped by day, with search, a needs-review
// view, a category filter from Home, quick categorizing, bulk select, and the
// card bill and gone-row answers. Greets instead before the first sync.
// Spec 11: the row menu (rule, ignore, trash), card bills hidden behind a
// toggle, and the "Always put X in Y?" offer after sorting a row by hand.
// Spec 17: the period's Income, Spent and Left on top, sort and filters kept
// in the URL, a click on a row's category filters to it, and Ctrl+F.
// Spec 20: select all (top and per day), notes, and cash rows typed by hand.
// Spec 31: Ctrl+A and Esc, and the column headers that sort the list.
// Spec 36: the rows are one Tab stop with arrow keys, Delete and I act on
// the selection or the focused row, and the Paid back dialogs open here.
// Spec 55: Paid with (row menu, bulk bar and key P).
// Spec 59: count a charge the bank dropped (row menu, review prompt).
// Spec 62: each column header holds its filter; the search box is in Description's.
// The pieces live in components/transactions; this page wires them together.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { ArrowLeftRight, CircleCheck, Plus, SearchX } from "lucide-react";
import type { Category, IsoDate, TransactionFilter, TransactionRow as Row } from "@shared/types";
import { s } from "@/strings";
import { showFailure } from "@/lib/failure";
import { cn } from "@/lib/utils";
import {
  useAccounts,
  useCashWallet,
  useSharedGroups,
  useCategories,
  useFirstRun,
  useTransactions,
  useUpdateTransactions,
} from "@/lib/hooks";
import { useKept, useReviewActions, useRowActions } from "@/lib/review-actions";
import { useAddKnownPlace } from "@/lib/rule-actions";
import { allIgnored, menuTargets, shouldOfferRule, suggestFor } from "@/lib/review-rows";
import { useShot } from "@/lib/shot";
import { usePeriod } from "@/lib/month-context";
import { usePeriodSummary } from "@/components/home/period-data";
import { rangeLabel } from "@/components/home/period-words";
import { shiftMonth } from "@/lib/month";
import { indexCategories } from "@/lib/categories";
import { groupByDay } from "@/lib/day-groups";
import { Page } from "@/components/layout/page";
import { Skeleton } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/common/segmented";
import { EmptyState, QueryError } from "@/components/common/empty-state";
import { Welcome } from "@/components/common/welcome";
import { TransactionRow } from "@/components/transactions/transaction-row";
import { BulkBar } from "@/components/transactions/bulk-bar";
import { usePaidWith, usePaidWithShot } from "@/components/transactions/paid-with-actions";
import { SummaryBar } from "@/components/transactions/summary-bar";
import { FilterChips } from "@/components/transactions/list-tools";
import { ListHeader } from "@/components/transactions/list-header";
import {
  chipsFor,
  clearFilters,
  groupsByDay,
  onlyCategory,
  readView,
  toFilter,
  writeView,
  type FilterColumn,
  type ListView,
} from "@/components/transactions/list-view";
import { onFind, takeFindRequest } from "@/components/transactions/find";
import { isMac, keyFor } from "@/lib/shortcuts";
import { useShortcuts } from "@/lib/use-shortcuts";
import { useDebounced } from "@/lib/use-debounced";
import { useRoving } from "@/lib/roving";
import { Hint } from "@/components/ui/tooltip";
import { useRuleEditor } from "@/components/rules/rule-editor-provider";
import { checkState, keyTargets } from "@/components/transactions/selection";
import { focusedRowId, useSelection } from "@/components/transactions/use-selection";
import { DayHeader, SelectBox } from "@/components/transactions/day-header";
import { rowMenu, sharedPaidWith, type RowMenuActions } from "@/components/transactions/row-menu-entries";
import { offerRule } from "@/components/transactions/rule-offer";
import { useDemoShot } from "@/components/transactions/demo-shot";
import { SharedPaymentDialog, useSharedPayment } from "@/components/transactions/shared-payment";
import { ManualDialog, announceCash } from "@/components/transactions/manual-dialog";

const failed = (e: unknown) => showFailure(e, s.errors.failed.update);

export function TransactionsPage() {
  const { choice, range, showMonth } = usePeriod();
  const [params, setParams] = useSearchParams();
  const view = useMemo(() => readView(params), [params]);
  const review = view.review;
  const [search, setSearch] = useState("");
  const [showBills, setShowBills] = useState(false);
  const query = useDebounced(search.trim(), 200);
  const searchBox = useRef<HTMLInputElement>(null);
  const shotName = useShot();
  // spec 62: which column's filter is open. `?shot=filter-amount` and so on open one for a screenshot.
  const [openFilter, setOpenFilter] = useState<FilterColumn | null>(() => shotFilter(shotName));

  // Ctrl+F (spec 17): open the Description filter on its search box, now or on
  // arrival. Not over a dialog. A box that is already open is focused again.
  const focusSearch = useCallback(() => {
    if (document.querySelector('[data-slot="dialog-content"]')) return;
    setOpenFilter("name");
    searchBox.current?.focus();
    searchBox.current?.select();
  }, []);
  useEffect(() => {
    // Arriving from another page: open once the header is there. Not cleared on
    // cleanup, because the request is taken only once.
    if (takeFindRequest()) setTimeout(focusSearch);
    return onFind(focusSearch);
  }, [focusSearch]);

  const categories = useCategories();
  const index = useMemo(() => indexCategories(categories.data), [categories.data]);
  const accounts = useAccounts();
  const accountById = useMemo(() => new Map((accounts.data ?? []).map((a) => [a.id, a])), [accounts.data]);
  const walletId = useCashWallet().data?.id ?? null;
  const sharedGroups = useSharedGroups().data;
  const groupNames = useMemo(() => new Map((sharedGroups ?? []).map((g) => [g.accountId, g.name])), [sharedGroups]);
  const summary = usePeriodSummary(range);

  // Card bills never count, so they stay out of the way unless asked for.
  const filter = useMemo<TransactionFilter>(
    () => toFilter(view, index, { ...range, search: query, showBills }),
    [view, index, range, query, showBills],
  );
  const tx = useTransactions(filter);
  const bills = useTransactions({ ...filter, hideInternal: undefined, sort: undefined, flows: ["internal"] });
  const hasSettleUps = bills.data?.rows.some((row) => row.shared) ?? false;
  // A Splitwise expense that asks for its payment always shows, so it is not one of the hidden.
  const billCount = view.flows.length ? 0 : (bills.data?.rows.filter((row) => row.flags.length === 0).length ?? 0);
  const rows = useMemo(() => tx.data?.rows ?? [], [tx.data]);
  const byDay = groupsByDay(view.sort);
  const groups = useMemo(
    () => (byDay ? groupByDay(rows, tx.data?.days) : [{ date: "", rows, spent: 0, income: 0 }]),
    [rows, byDay, tx.data],
  );
  const chips = chipsFor(view, index, accountById, walletId, search, groupNames);
  const update = useUpdateTransactions();
  const actions = useReviewActions();
  const kept = useKept();
  const firstRun = useFirstRun();
  const rowActions = useRowActions();
  const paidWith = usePaidWith();
  // spec 55: the bulk bar's Paid with list, open from its button or the P key.
  const [paidWithOpen, setPaidWithOpen] = useState(false);
  const { openEditor } = useRuleEditor();
  const addKnownPlace = useAddKnownPlace();

  // Selection belongs to one filter; changing month or filters starts fresh.
  const selection = useSelection(rows, JSON.stringify(filter));
  const selected = selection.selected;
  const selectedRows = rows.filter((r) => selected.has(r.id));
  // spec 20: the box above the list (hidden card bills are not in `rows`).
  const allIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const allState = checkState(allIds, selected);
  const mac = isMac();

  // spec 36: the rows are one Tab stop; arrow keys move, Shift+arrows extend the selection.
  const { list, item, guard } = useRoving(allIds, {
    onMove: (from, to, e) => {
      const a = allIds[from];
      const b = allIds[to];
      if (e.shiftKey && a !== undefined && b !== undefined) selection.extend(a, b);
    },
  });
  const position = useMemo(() => new Map(allIds.map((id, i) => [id, i])), [allIds]);

  // spec 20: the note box of one row, and the cash form (a row to edit, or null to add).
  const [noteRow, setNoteRow] = useState<number | null>(null);
  const [cashForm, setCashForm] = useState<{ open: boolean; row: Row | null; date: IsoDate | null }>({ open: false, row: null, date: null });
  // spec 54 (F112): Add cash on one day; null starts on today.
  const addCashOn = (date: IsoDate | null) => setCashForm({ open: true, row: null, date });
  // spec 54 (F114): Show it. The month changes, whatever hides the row is cleared, and the
  // row is found once the list has loaded (see the effect below).
  const [jump, setJump] = useState<{ id: number } | null>(null);
  const shown = useRef<object | null>(null);
  const showCash = (id: number, date: IsoDate) => {
    setSearch("");
    setParams((p) => writeView(p, clearFilters(readView(p))), { replace: true });
    showMonth(date.slice(0, 7));
    setJump({ id });
  };
  const listReady = tx.data !== undefined && !tx.isPlaceholderData && !tx.isFetching && search.trim() === query;
  useEffect(() => {
    if (jump === null || !listReady || shown.current === jump) return;
    shown.current = jump;
    if (rows.some((r) => r.id === jump.id)) showRow(jump.id, shotName === "cash-shown");
  }, [jump, listReady, rows, shotName]);

  // spec 31: Ctrl+A selects the rows the top box would; Esc clears them.
  // spec 36: Delete moves to Trash and I toggles Ignore, on the selection or
  // else the focused row. I keeps the selection, so a second I undoes it.
  const keyRows = () => keyTargets(rows, selected, focusedRowId());
  const trashRows = (targets: Row[]) => {
    if (targets.length > 0) rowActions.trash(targets, selection.clear);
  };
  const toggleIgnored = (targets: Row[]) => {
    if (targets.length > 0) rowActions.setIgnored(targets, !allIgnored(targets));
  };
  useShortcuts({
    selectAll: rows.length > 0 ? () => selection.selectAll(allIds) : undefined,
    clearSelection: selected.size > 0 ? selection.clear : undefined,
    deleteRows: rows.length > 0 ? () => trashRows(keyRows()) : undefined,
    ignoreRows: rows.length > 0 ? () => toggleIgnored(keyRows()) : undefined,
    paidWith: selected.size > 0 ? () => setPaidWithOpen(true) : undefined,
    addCash: () => addCashOn(rows.find((r) => r.id === focusedRowId())?.date ?? null),
  });
  // Screenshot aid (dev start route only): `?shot=ctrl-a` presses Ctrl+A.
  const listed = rows.length > 0;
  useEffect(() => {
    if (shotName !== "ctrl-a" || !listed) return;
    const id = setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", ctrlKey: true })), 400);
    return () => clearTimeout(id);
  }, [shotName, listed]);

  useRowKeysShot(rows, selection.set);
  usePaidWithShot(rows, selection.set, setPaidWithOpen);
  useCashShots(rows, () => addCashOn(null), showCash);

  const makeRule = (targets: Row[], category?: Category) =>
    suggestFor(targets.map((r) => r.id), category).then((draft) => openEditor({ draft, optIn: true }), failed);

  const offer = (row: Row, category: Category, still = false) =>
    offerRule(
      row,
      category,
      { addKnownPlace: () => addKnownPlace(row.description, category), makeRule: () => void makeRule([row], category) },
      still,
    );

  const categorize = (ids: number[], category: Category | null, one?: Row) => {
    const offered = one !== undefined && shouldOfferRule(one, category);
    update.mutate(
      { ids, patch: { categoryId: category?.id ?? null } },
      {
        onSuccess: ({ updated }) => {
          if (offered && one && category) void offer(one, category);
          else toast.success(category ? s.transactions.categorized(category.name, updated) : s.transactions.uncategorizedDone(updated));
          selection.clear();
        },
        onError: failed,
      },
    );
  };
  const onRowCategory = (row: Row, c: Category | null) => categorize([row.id], c, row);

  const payment = useSharedPayment();
  const menuActions: RowMenuActions = {
    makeRule: (targets) => void makeRule(targets),
    addKnownPlace,
    openNote: setNoteRow,
    editCash: (row) => setCashForm({ open: true, row, date: null }),
    setPaidWith: paidWith.set,
    setIgnored: rowActions.setIgnored,
    setGoneCounted: rowActions.setGoneCounted,
    trash: rowActions.trash,
    choosePayment: payment.ask,
    unmatch: payment.unmatch,
    clearSelection: selection.clear,
  };
  const menuFor = (row: Row) => rowMenu(row, menuTargets(row, selected, rows), index, menuActions);

  const shot = useDemoShot(rows, {
    select: selection.set,
    setShowBills,
    lastMonth: () => showMonth(shiftMonth(choice.month, -1)),
    offerRule: offer,
    index,
    openNote: setNoteRow,
    openCash: () => setCashForm({ open: true, row: null, date: null }),
    countDropped: (row) => rowActions.setGoneCounted([row], true),
    choosePayment: payment.ask,
  });

  const setView = (next: ListView) => setParams((p) => writeView(p, next), { replace: true });
  // Every filter and the search off; `keep` holds what stays (the Needs review view).
  const clearAll = (keep?: Partial<ListView>) => {
    setSearch("");
    setView({ ...clearFilters(view), ...keep });
  };

  const filtered = Boolean(query) || chips.length > 0;
  const reviewCount = summary.data?.needsReview ?? 0;

  if (firstRun) {
    return (
      <Page title={s.transactions.title}>
        <Welcome onAddCash={() => setCashForm({ open: true, row: null, date: null })} />
        <ManualDialog
          open={cashForm.open}
          onOpenChange={(open) => setCashForm((f) => ({ ...f, open }))}
          row={null}
          index={index}
        />
      </Page>
    );
  }

  return (
    <Page title={s.transactions.title} withMonth>
      <SummaryBar summary={summary.data} current={summary.data?.inProgress ?? false} />
      <div className="rounded-3xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-3 px-6 py-4">
          <Segmented
            value={review ? "review" : "all"}
            onChange={(v) => setView({ ...view, review: v === "review" })}
            options={[
              { value: "all", label: s.transactions.all },
              {
                value: "review",
                label: (
                  <>
                    {s.transactions.needsReview}
                    {reviewCount > 0 && (
                      <span className="rounded-full bg-status-heads-up/20 px-1.5 text-[11px] leading-4 font-semibold tabular-nums">
                        {reviewCount}
                      </span>
                    )}
                  </>
                ),
              },
            ]}
          />
          {(billCount > 0 || showBills) && (
            <Hint label={s.cardBills.hint}>
              <button
                type="button"
                aria-pressed={showBills}
                onClick={() => setShowBills((v) => !v)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50",
                  showBills ? "border-foreground/20 bg-accent text-foreground" : "border-border bg-background text-muted-foreground",
                )}
              >
                <ArrowLeftRight className="size-3.5" />
                {hasSettleUps
                  ? showBills
                    ? s.cardBills.hideWithSettleUps
                    : s.cardBills.showWithSettleUps(billCount)
                  : showBills
                    ? s.cardBills.hide
                    : s.cardBills.show(billCount)}
              </button>
            </Hint>
          )}
        </div>
        <FilterChips chips={chips} onChange={setView} onClearSearch={() => setSearch("")} onClearAll={clearAll} />
        {/* spec 20: select every row shown, and add a cash row. Spec 31: the
            column headers below it, both staying in view while the list scrolls. */}
        <div className="sticky top-16 z-10 bg-card">
          <div className="flex h-12 items-center gap-1 border-t border-border pe-4">
            {rows.length > 0 && (
              <Hint
                label={allState === "all" ? s.selectAll.clear : s.selectAll.all}
                keys={keyFor(allState === "all" ? "clearSelection" : "selectAll", mac)}
              >
                <span className="flex items-center gap-1">
                  <SelectBox
                    state={allState}
                    label={allState === "all" ? s.selectAll.clear : s.selectAll.allShown(allIds.length)}
                    onToggle={() => selection.toggleMany(allIds)}
                  />
                  <span className="text-[13px] text-muted-foreground">
                    {selected.size > 0 ? s.transactions.selected(selected.size) : s.selectAll.all}
                  </span>
                </span>
              </Hint>
            )}
            <Hint label={s.cash.addHint}>
              <Button variant="ghost" size="sm" className="ms-auto rounded-full" onClick={() => setCashForm({ open: true, row: null, date: null })}>
                <Plus />
                {s.cash.add}
              </Button>
            </Hint>
          </div>
          {/* spec 62: kept when nothing is listed, so a filter can be changed or cleared. */}
          <ListHeader
            view={view}
            onChange={setView}
            open={openFilter}
            onOpenChange={setOpenFilter}
            search={search}
            onSearch={setSearch}
            searchRef={searchBox}
            index={index}
            accounts={accounts.data ?? []}
            walletId={walletId}
            groupNames={groupNames}
            range={range}
          />
        </div>

        {tx.isError ? (
          <QueryError error={tx.error} className="border-t border-border" />
        ) : !tx.data ? (
          <div className="space-y-3 border-t border-border px-6 py-5">
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="border-t border-border">
            {review && !filtered ? (
              <EmptyState icon={CircleCheck} title={s.transactions.reviewDoneTitle} body={s.transactions.reviewDoneBody} />
            ) : filtered ? (
              <EmptyState
                icon={SearchX}
                title={s.transactions.noMatchTitle}
                body={s.transactions.noMatchBody}
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => clearAll({ review })}
                  >
                    {s.common.clear}
                  </Button>
                }
              />
            ) : (
              <EmptyState title={s.transactions.emptyTitle(rangeLabel(range))} body={s.transactions.emptyBody} />
            )}
          </div>
        ) : (
          <>
            <span {...guard("before")} />
            <div ref={list} className={cn("pb-2 transition-opacity", tx.isPlaceholderData && "opacity-60")}>
              {groups.map((g) => (
                <Fragment key={g.date}>
                  {byDay && <DayHeader group={g} selected={selected} onToggle={selection.toggleMany} onAddCash={addCashOn} />}
                  {g.rows.map((row) => (
                    <TransactionRow
                      key={row.id}
                      row={row}
                      account={accountById.get(row.accountId)}
                      paysCard={row.paysCardAccountId != null ? accountById.get(row.paysCardAccountId) : undefined}
                      index={index}
                      selected={selected.has(row.id)}
                      selecting={selected.size > 0}
                      onToggle={selection.toggle}
                      onCategory={onRowCategory}
                      menu={() => menuFor(row)}
                      menuOpen={shot.menuRow === row.id}
                      hintOpen={shot.hintRow === row.id}
                      showDate={!byDay}
                      onFilterCategory={(id) => setView(onlyCategory(view, id))}
                      noteOpen={noteRow === row.id}
                      onNoteOpenChange={(open) => setNoteRow(open ? row.id : null)}
                      review={{
                        reviewing: review,
                        kept: kept.has(row.id),
                        busy: actions.busy(row) || (row.dropped && rowActions.busy) || (row.shared !== undefined && payment.busy),
                        onCount: (r) => rowActions.setGoneCounted([r], true),
                        onAnswer: actions.answer,
                        onDelete: actions.remove,
                        onKeep: actions.keep,
                        onChoosePayment: payment.ask,
                        onOwnPayment: payment.own,
                      }}
                      roving={item(position.get(row.id) ?? 0)}
                    />
                  ))}
                </Fragment>
              ))}
            </div>
            <span {...guard("after")} />
          </>
        )}
      </div>
      {tx.data && rows.length > 0 && (
        <p className="mt-4 text-center text-xs text-muted-foreground">{s.transactions.count(rows.length)}</p>
      )}

      {selected.size > 0 && (
        <BulkBar
          count={selected.size}
          pending={update.isPending || rowActions.busy || paidWith.busy}
          index={index}
          ignored={allIgnored(selectedRows)}
          onCategory={(c) => categorize([...selected], c)}
          onMakeRule={() => void makeRule(selectedRows)}
          onIgnore={() => rowActions.setIgnored(selectedRows, !allIgnored(selectedRows), selection.clear)}
          paidWith={sharedPaidWith(selectedRows)}
          onPaidWith={(value) => paidWith.set(selectedRows, value, selection.clear)}
          paidWithOpen={paidWithOpen}
          onPaidWithOpenChange={setPaidWithOpen}
          onTrash={() => rowActions.trash(selectedRows, selection.clear)}
          onClear={selection.clear}
        />
      )}
      <ManualDialog
        open={cashForm.open}
        onOpenChange={(open) => setCashForm((f) => ({ ...f, open }))}
        row={cashForm.row}
        date={cashForm.date}
        onShow={showCash}
        index={index}
      />
      <SharedPaymentDialog payment={payment} accountById={accountById} />
    </Page>
  );
}

/**
 * Screenshot aid (spec 36): `?shot=row-keys` selects two rows and puts
 * keyboard focus on the row after them, as Shift+Down then Down would. The
 * hidden screenshot window runs no transitions and never has focus, so the
 * rows' transitions are switched off and the row is marked as focused.
 */
function useRowKeysShot(rows: Row[], select: (ids: Set<number>) => void): void {
  const shot = useShot();
  const ready = rows.length > 0;
  useEffect(() => {
    if (shot !== "row-keys" || !ready) return;
    const id = setTimeout(() => {
      const [a, b, c] = rows.slice(1, 4);
      if (!a || !b || !c) return;
      for (const el of document.querySelectorAll<HTMLElement>("[data-row-id], [data-row-id] *")) el.style.transition = "none";
      select(new Set([a.id, b.id]));
      const row = document.querySelector<HTMLElement>(`[data-row-id="${c.id}"]`);
      row?.setAttribute("data-shot-focus", "");
      row?.querySelector<HTMLElement>("[data-row-focus]")?.focus();
    }, 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot, ready]);
}

/**
 * Show it (spec 54, F114): focus the row, scroll it to the middle and let it
 * glow for about two seconds (see `data-flash` in globals.css). `hold` keeps
 * the glow still for a screenshot.
 */
function showRow(id: number, hold = false): void {
  const row = document.querySelector<HTMLElement>(`[data-row-id="${id}"]`);
  if (!row) return;
  row.scrollIntoView({ block: "center" });
  row.querySelector<HTMLElement>("[data-row-focus]")?.focus({ preventScroll: true });
  row.setAttribute("data-flash", "");
  if (hold) row.setAttribute("data-shot-hold", "");
  else setTimeout(() => row.removeAttribute("data-flash"), 2000);
}

/**
 * Screenshot aids (spec 54, dev start route only): `?shot=cash-neither` opens
 * the Add cash form on Neither, `cash-added` shows the message with Show it,
 * `cash-shown` jumps to a row and holds its glow, `day-plus` shows the first
 * day's "+" as if the pointer were on it.
 */
function useCashShots(rows: Row[], openCash: () => void, show: (id: number, date: IsoDate) => void): void {
  const shot = useShot();
  const ready = rows.length > 0;
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => {
      if (shot === "cash-neither") openCash();
      if (shot === "cash-added") announceCash(false, () => undefined, true);
      const target = rows[2];
      if (shot === "cash-shown" && target) show(target.id, target.date);
      if (shot === "day-plus") document.querySelector("[data-day-header]")?.setAttribute("data-shot-hover", "");
    }, 400);
    return () => clearTimeout(id);
    // Once per load: refreshed rows must not repeat it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot, ready]);
}

/** Screenshot aid (spec 62): `?shot=filter-<column>` opens that column's filter. */
function shotFilter(shot: string | null): FilterColumn | null {
  const columns: FilterColumn[] = ["date", "name", "category", "account", "amount"];
  return columns.find((c) => shot === `filter-${c}`) ?? null;
}
