// Match Splitwise (spec 65): what the user paid there on the left, the bank,
// card and cash transactions it can be on the right. Nothing counts differently
// until the user accepts it here.

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ArrowRight, FileInput, FileUp, Sparkles, Users } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import type { PaymentSort, SharedItem } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { ReviewDialog } from "@/components/splitwise/review-dialog";
import { usePeriod } from "@/lib/month-context";
import { useAccounts, useSharedGroups } from "@/lib/hooks";
import { useShot } from "@/lib/shot";
import { Page } from "@/components/layout/page";
import { Card } from "@/components/common/card";
import { EmptyState, QueryError } from "@/components/common/empty-state";
import { Segmented } from "@/components/common/segmented";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { useSharedFile } from "@/components/accounts/shared-file";
import { ItemDetails } from "@/components/splitwise/item-details";
import { ItemList } from "@/components/splitwise/item-list";
import { ListTools, PaneTitle } from "@/components/splitwise/list-tools";
import { useItemCategory, useMatchActions, useSharedItems } from "@/components/splitwise/match-actions";
import { currentItem, findItems, inGroup, inTab, itemSize, MATCH_TABS, nextOpen, readTab, SORTS, sorted, suggestionsIn, waiting, type MatchTab, type Sort, type Suggestion } from "@/components/splitwise/match-view";
import { readPlace, savePlace } from "@/components/splitwise/match-place";
import { formatDateNumeric } from "@/lib/format";
import { isMac, isMod, letterOf } from "@/lib/shortcuts";
import { AnswerPanel } from "@/components/splitwise/answer-panel";
import { PaymentPanel } from "@/components/splitwise/payment-panel";

export function SplitwisePage() {
  const [params, setParams] = useSearchParams();
  const tab = readTab(params.get("tab"));
  const groupId = Number(params.get("group")) || null;
  const items = useSharedItems();
  const groupsQuery = useSharedGroups();
  const groups = groupsQuery.data ?? [];
  const accounts = useAccounts().data;
  const accountById = useMemo(() => new Map((accounts ?? []).map((a) => [a.id, a])), [accounts]);
  const [chosen, setChosen] = useState(readPlace);
  // After an answer the next line takes focus, once the list has changed.
  const goOn = useRef(false);
  const actions = useMatchActions((id) => {
    goOn.current = true;
    setChosen({ id, index: 0 });
  });
  const sorting = useItemCategory();
  const { showMonth } = usePeriod();
  const navigate = useNavigate();
  const picker = useSharedFile();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const [paymentSort, setPaymentSort] = useState<PaymentSort>("match");
  const root = useRef<HTMLDivElement>(null);

  // A group removed since the link was made shows all of them.
  const group = groups.some((g) => g.accountId === groupId) ? groupId : null;
  const mine = inGroup(items.data ?? [], group);
  const inThisTab = inTab(mine, tab);
  const shown = sorted(findItems(inThisTab, search), sort, itemSize);
  const current = currentItem(shown, chosen);
  const suggestions = suggestionsIn(mine);
  const [reviewing, setReviewing] = useState<Suggestion[] | null>(null);
  const toAnswer = waiting(mine).length;
  const old = inTab(mine, "open").filter((i) => i.historyFrom !== null);
  const all = mine.length - old.length;
  const done = all - toAnswer;
  // The expense whose payment is being looked for in the full list.
  const [finding, setFinding] = useState<number | null>(null);
  const asks = current?.kind === "expense" && current.state !== "matched" && finding !== current.id;

  const set = (key: "tab" | "group", value: string | null) => {
    setChosen(null);
    setParams(
      (p) => {
        if (value === null) p.delete(key);
        else p.set(key, value);
        return p;
      },
      { replace: true },
    );
  };
  const selectedItem = () => root.current?.querySelector<HTMLElement>('[data-match-item][aria-selected="true"]') ?? null;
  const focusItem = () => selectedItem()?.focus();
  // The payments may still be loading; the panel takes focus once they are there.
  const toPayments = useRef(false);
  const focusPayment = () => {
    const list = root.current?.querySelector("[data-match-payments]");
    // The question: its first answer that can be pressed, else the category it needs.
    const first = root.current?.querySelector<HTMLElement>("[data-answer]:not(:disabled)") ?? (asks ? root.current?.querySelector<HTMLElement>("[data-item-category] [data-category-picker]") : null);
    const row = first ?? list?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list?.querySelector<HTMLElement>('[role="option"]');
    toPayments.current = !row;
    row?.focus();
  };
  /** To the full list, or back to the question. Focus goes along. */
  const goTo = (find: boolean) => {
    setFinding(find && current ? current.id : null);
    setTimeout(focusPayment);
  };
  const answer = (send: () => void) => {
    goOn.current = true;
    send();
    // Read before the answer lands; under the other tabs the line leaves by itself.
    if (tab === "all" && current) setChosen((was) => nextOpen(shown, shown.indexOf(current)) ?? was);
  };
  const openSearch = () => root.current?.querySelector<HTMLElement>("[data-item-category] [data-category-picker]")?.click();
  const needsCategory = asks && current.state === "open" && current.categoryId === null;
  // Enter right after a pick waits until the category is saved.
  const pressed = useRef<"card" | "cash" | null>(null);
  /** Enter on a line presses its answer: the card. With Shift, cash. Without a category it asks for one. */
  const press = (cash: boolean) => {
    if (sorting.busy) {
      pressed.current = cash ? "cash" : "card";
      return;
    }
    if (!asks || current.state !== "open") return focusPayment();
    if (needsCategory) return openSearch();
    root.current?.querySelector<HTMLElement>(`[data-answer="${cash ? "cash" : "card"}"]`)?.click();
  };
  const pressNow = useEffectEvent(press);
  useEffect(() => {
    if (sorting.busy || pressed.current === null) return;
    const cash = pressed.current === "cash";
    pressed.current = null;
    pressNow(cash);
  }, [sorting.busy]);
  /** The next line: ready for its category, or for Enter. One older than the history needs neither. */
  const start = useEffectEvent(() => {
    selectedItem()?.focus();
    if (needsCategory && current.historyFrom === null) openSearch();
  });
  const currentId = current?.id;
  useEffect(() => {
    if (!goOn.current) return;
    goOn.current = false;
    start();
  }, [currentId]);
  const undoKey = useEffectEvent((e: KeyboardEvent) => {
    if (!isMod(e, isMac()) || e.shiftKey || e.altKey || e.repeat || letterOf(e) !== "z") return;
    // Text being typed keeps its own undo; the next line's empty category search does not need it.
    if (e.target instanceof HTMLInputElement && e.target.value !== "") return;
    if (document.querySelector('[data-slot="dialog-content"]')) return;
    e.preventDefault();
    actions.undoLast();
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => undoKey(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const [clicks, setClicks] = useState(0);
  useEffect(() => {
    if (clicks > 0) start();
  }, [clicks]);
  // Opening the page: the keys work at once.
  const hasItems = currentId !== undefined;
  useEffect(() => {
    if (hasItems) selectedItem()?.focus({ preventScroll: true });
  }, [hasItems]);

  useEffect(() => {
    if (currentId === undefined) return;
    savePlace(currentId);
    // Back from another page, the line may be far down the list.
    root.current?.querySelector('[data-match-item][aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [currentId]);

  // Screenshot aid: `?shot=match-ask` chooses the first line with no suggestion, `match-less` one that may be less spending.
  const shot = useShot();
  const ready = items.isSuccess;
  useEffect(() => {
    if ((shot !== "match-ask" && shot !== "match-less") || !ready) return;
    const id = setTimeout(() => {
      const index = shown.findIndex((i) => (shot === "match-less" ? i.share === 0 : i.payment === null && i.kind === "expense"));
      const item = shown[index];
      if (item) setChosen({ id: item.id, index });
    }, 300);
    return () => clearTimeout(id);
    // Once per load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot, ready]);

  // Nothing imported yet: the page is where to start.
  if (groupsQuery.data?.length === 0) {
    return (
      <Page title={s.match.title}>
        <div {...picker.dropArea}>
          <Card className={cn("transition-colors", picker.over && "border-primary bg-primary/[0.06]")}>
            <EmptyState
              icon={Users}
              title={picker.over ? s.shared.drop : s.match.start.title}
              body={
                <>
                  {s.match.start.body}
                  <span className="mt-3 block">{s.shared.howTo}</span>
                </>
              }
              action={
                <Button onClick={picker.choose}>
                  <FileUp />
                  {s.match.add}
                </Button>
              }
            />
          </Card>
          {picker.parts}
        </div>
      </Page>
    );
  }

  return (
    <Page title={s.match.title}>
      <div {...picker.dropArea} className={cn("rounded-3xl", picker.over && "outline-2 outline-offset-8 outline-primary outline-dashed")}>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<MatchTab>
          label={s.match.title}
          value={tab}
          onChange={(t) => set("tab", t)}
          options={MATCH_TABS.map((t) => ({ value: t, label: <TabLabel tab={t} items={mine} /> }))}
        />
        {groups.length > 1 && (
          <Segmented
            label={s.match.group}
            value={String(group ?? "all")}
            onChange={(v) => set("group", v === "all" ? null : v)}
            options={[{ value: "all", label: s.match.allGroups }, ...groups.map((g) => ({ value: String(g.accountId), label: <span dir="auto">{g.name}</span> }))]}
          />
        )}
        <Button variant="outline" className="ms-auto" onClick={picker.choose}>
          <FileUp />
          {s.match.add}
        </Button>
      </div>

      {mine.length > 0 && (
        <div className="mt-3 flex min-h-9 items-center gap-3 text-sm text-muted-foreground">
          <div className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-secondary" aria-hidden>
            <div className="h-full rounded-full bg-primary" style={{ width: `${(100 * done) / Math.max(1, all)}%` }} />
          </div>
          {s.match.progress(done, all)}
          {old.length > 0 && old[0]?.historyFrom && <span>{s.match.ask.oldCount(old.length, formatDateNumeric(old[0].historyFrom))}</span>}
          {suggestions.length > 0 && (
            <span className="ms-auto flex items-center gap-3">
              <span className="flex items-center gap-2 font-medium text-foreground">
                <Sparkles className="size-4 text-primary" />
                {s.match.found(suggestions.length)}
              </span>
              <Button size="sm" onClick={() => setReviewing(suggestions)}>
                {s.match.review(suggestions.length)}
              </Button>
            </span>
          )}
        </div>
      )}
      {reviewing && (
        <ReviewDialog
          suggestions={reviewing}
          accountById={accountById}
          busy={actions.busy}
          onClose={() => setReviewing(null)}
          onMatch={(pairs) => {
            setReviewing(null);
            answer(() => actions.matchAll(pairs));
          }}
        />
      )}

      <div ref={root} className="mt-3">
        {items.isError ? (
          <Card>
            <QueryError error={items.error} />
          </Card>
        ) : !items.data ? (
          <Skeleton className="h-96 w-full rounded-3xl" />
        ) : inThisTab.length === 0 ? (
          <Card>
            <EmptyState title={s.match.empty[tab].title} body={s.match.empty[tab].body} />
          </Card>
        ) : (
          <div className="relative grid h-[calc(100vh-13.25rem)] min-h-[30rem] grid-cols-2 gap-4">
            <span className="absolute start-1/2 top-5 z-10 flex size-9 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-card text-primary shadow-sm" aria-hidden>
              <ArrowRight className="size-4" strokeWidth={2.25} />
            </span>
            <Card className="flex min-h-0 flex-col p-0">
              <div className="space-y-3 border-b border-border px-5 py-4">
                <PaneTitle icon={FileInput} label={s.match.incoming} title={s.match.expenses}>
                  <span className="me-3">{s.match.expensesBody}</span>
                </PaneTitle>
              {current && (
                <ItemDetails
                  key={current.id}
                  item={current}
                  busy={actions.busy}
                  onEndRule={() => actions.endRule(current.id)}
                  sorting={sorting}
                  // Not when focus is on a line already, or on its way to the next one.
                  onClosed={() => !goOn.current && !document.activeElement?.closest("[data-match-item]") && selectedItem()}
                />
              )}
                <ListTools
                  search={search}
                  onSearch={(text) => {
                    setSearch(text);
                    setChosen(null);
                  }}
                  placeholder={s.match.searchItems}
                  sorts={SORTS}
                  sort={sort}
                  onSort={(next) => {
                    setSort(next);
                    setChosen(null);
                  }}
                />
              </div>
              {shown.length === 0 && <p className="px-5 py-8 text-center text-sm text-muted-foreground">{s.match.noItem}</p>}
              <ItemList
                items={shown}
                current={current}
                showGroup={group === null && groups.length > 1}
                onChoose={(item, index) => {
                  toPayments.current = false;
                  setChosen({ id: item.id, index });
                }}
                onClickItem={() => setClicks((n) => n + 1)}
                onEnter={press}
                onToPayments={focusPayment}
              />
            </Card>
            <Card className="flex min-h-0 flex-col p-0">
              {current &&
                (asks ? (
                  <AnswerPanel
                    key={current.id}
                    item={current}
                    busy={actions.busy || sorting.busy}
                    onTakeOff={(category, all) => answer(() => actions.setBack(current, category, all))}
                    onOwn={(own, category) => answer(() => actions.setOwn(current, own, category))}
                    onFind={() => goTo(true)}
                    onCashKey={() => press(true)}
                    onBack={focusItem}
                  />
                ) : (
                  <PaymentPanel
                    key={current.id}
                    item={current}
                    accountById={accountById}
                    busy={actions.busy}
                    sort={paymentSort}
                    onSort={setPaymentSort}
                    onMatch={(bankId) => answer(() => actions.match(current, bankId))}
                    onUnmatch={() => answer(() => actions.unmatch(current))}
                    onOwn={(own) => answer(() => actions.setOwn(current, own))}
                    onLoaded={() => {
                  if (toPayments.current) focusPayment();
                    }}
                    onQuestion={current.kind === "expense" ? () => goTo(false) : undefined}
                    onShow={(payment) => {
                  showMonth(payment.shownOn.slice(0, 7));
                  void navigate("/transactions", { state: { show: payment.id } });
                    }}
                    onBack={focusItem}
                  />
                ))}
            </Card>
          </div>
        )}
      </div>
      {picker.parts}
      </div>
    </Page>
  );
}

function TabLabel({ tab, items }: { tab: MatchTab; items: SharedItem[] }) {
  return (
    <>
      {s.match.tab[tab]}
      <span className="text-xs text-muted-foreground tabular-nums">{tab === "open" ? waiting(items).length : inTab(items, tab).length}</span>
    </>
  );
}
