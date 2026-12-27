// Spec 62: what each column header's filter popover holds. The choices are
// lists with one Tab stop each (arrow keys move, Space or Enter ticks); they
// apply at once. The days and the amounts are typed, and apply on Enter.

import { useState, type ReactNode, type RefObject } from "react";
import { Check, CircleOff, Search } from "lucide-react";
import { PAID_WITH, type Account, type IsoDate } from "@shared/types";
import { shekelText } from "@shared/money";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { colorOf, treeOf, type CategoryIndex } from "@/lib/categories";
import { useRoving } from "@/lib/roving";
import { accountLabel } from "@/components/common/chips";
import { DateField } from "@/components/common/date-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/misc";
import { FLOW_CHOICES, readAmountRange, toggle, type FlowChoice, type ListView } from "./list-view";
import { PAID_WITH_ICON } from "./row-menu-entries";

interface FilterProps {
  view: ListView;
  onChange: (view: ListView) => void;
}

interface Choice {
  key: string;
  on: boolean;
  toggle: () => void;
  content: ReactNode;
  className?: string;
}

/** A titled list of tick boxes. */
function Choices({ title, choices, empty }: { title: string; choices: Choice[]; empty?: string }) {
  const { list, item } = useRoving(choices.map((c) => c.key));
  return (
    <div className="pb-1">
      <div className="px-2 pt-2 pb-1 text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{title}</div>
      {choices.length === 0 && empty && <p className="px-2 py-1.5 text-xs text-muted-foreground">{empty}</p>}
      <div ref={list} role="group" aria-label={title}>
        {choices.map((c, i) => (
          <button
            key={c.key}
            {...item(i)}
            type="button"
            role="checkbox"
            aria-checked={c.on}
            onClick={c.toggle}
            className={cn(
              "flex w-full scroll-my-2 items-center gap-2.5 rounded-lg px-2 py-1.5 text-start text-sm transition-colors outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
              c.className,
            )}
          >
            <span
              className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded-[5px] border-[1.5px]",
                c.on ? "border-foreground bg-foreground text-background" : "border-foreground/30",
              )}
            >
              {c.on && <Check className="size-3" strokeWidth={3} />}
            </span>
            <span className="flex min-w-0 flex-1 items-center gap-2">{c.content}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const FIELD_LABEL = "flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted-foreground";

function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-2 text-xs text-destructive">
      {children}
    </p>
  );
}

/** Days from and to, inside the shown period (`range`). */
export function DateFilter({ view, range, onApply }: { view: ListView; range: { from: IsoDate; to: IsoDate }; onApply: (view: ListView) => void }) {
  const f = s.txTools.filter;
  const [from, setFrom] = useState<string>(view.dayFrom ?? "");
  const [to, setTo] = useState<string>(view.dayTo ?? "");
  const backwards = from !== "" && to !== "" && from > to;
  const apply = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // A box that does not hold a real day says so itself and is marked wrong.
    if (e.currentTarget.querySelector('[aria-invalid="true"]')) return;
    onApply({ ...view, dayFrom: from || undefined, dayTo: to || undefined });
  };
  const field = (label: string, value: string, set: (value: string) => void) => (
    <div className={FIELD_LABEL}>
      <span>{label}</span>
      <DateField
        value={value}
        onChange={set}
        min={range.from}
        max={range.to}
        label={label}
        invalid={backwards}
        inputClassName="h-8 px-2 pe-9 text-sm text-foreground"
      />
    </div>
  );
  return (
    <form onSubmit={apply} className="p-2">
      <div className="flex gap-2">
        {field(s.period.from, from, setFrom)}
        {field(s.period.to, to, setTo)}
      </div>
      {backwards ? <Problem>{s.period.fromAfterTo}</Problem> : <p className="mt-2 text-xs text-muted-foreground">{f.daysHint}</p>}
      <Button type="submit" className="mt-2.5 h-8 w-full rounded-lg" disabled={backwards}>
        {f.apply}
      </Button>
    </form>
  );
}

interface AccountProps extends FilterProps {
  accounts: Account[];
  /** The cash wallet's account id, offered as "Cash" when there is one. */
  walletId: number | null;
  /** Splitwise groups by account id (spec 65). */
  groupNames?: Map<number, string>;
}

/** Money accounts, Splitwise groups and Cash, and Paid with. */
export function AccountFilter({ view, onChange, accounts, walletId, groupNames }: AccountProps) {
  const account = (id: number, label: string): Choice => ({
    key: String(id),
    on: view.accounts.includes(id),
    toggle: () => onChange({ ...view, accounts: toggle(view.accounts, id) }),
    content: <span className="truncate">{label}</span>,
  });
  const money = accounts.map((a) => account(a.id, accountLabel(a)));
  for (const [id, name] of groupNames ?? []) money.push(account(id, name));
  if (walletId !== null) money.push(account(walletId, s.cash.chip));
  const paid = [...PAID_WITH, null].map((id): Choice => {
    const Icon = id === null ? CircleOff : PAID_WITH_ICON[id];
    return {
      key: id ?? "none",
      on: view.paidWith.includes(id),
      toggle: () => onChange({ ...view, paidWith: toggle(view.paidWith, id) }),
      content: (
        <>
          <Icon className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          {id === null ? s.paidWith.notSet : s.paidWith.label[id]}
        </>
      ),
    };
  });
  return (
    <>
      <Choices title={s.txTools.filter.accounts} choices={money} empty={s.txTools.filter.noAccounts} />
      <Choices title={s.paidWith.filter} choices={paid} />
    </>
  );
}

/**
 * The search box, Pending and Needs review. Below `lg` the account column is
 * hidden, so its choices are here too.
 */
export function DescriptionFilter({
  search,
  onSearch,
  searchRef,
  onDone,
  ...accountProps
}: AccountProps & {
  search: string;
  onSearch: (search: string) => void;
  searchRef?: RefObject<HTMLInputElement | null>;
  /** Enter in the search box: the list is already filtered, so just close. */
  onDone: () => void;
}) {
  const { view, onChange } = accountProps;
  const f = s.txTools.filter;
  return (
    <>
      <label className="relative block p-1">
        <Search className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={searchRef}
          value={search}
          dir="auto"
          aria-label={s.transactions.searchPlaceholder}
          placeholder={s.transactions.searchPlaceholder}
          onChange={(e) => onSearch(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => e.key === "Enter" && onDone()}
          className="h-9 rounded-full bg-background ps-9"
        />
      </label>
      <Choices
        title={f.other}
        choices={[
          { key: "pending", on: view.pending, toggle: () => onChange({ ...view, pending: !view.pending }), content: f.pending },
          { key: "review", on: view.review, toggle: () => onChange({ ...view, review: !view.review }), content: f.review },
        ]}
      />
      <div className="border-t border-border lg:hidden">
        <AccountFilter {...accountProps} />
      </div>
    </>
  );
}

/** The category tree and Uncategorized. Picking one means it and everything under it (spec 34). */
export function CategoryFilter({
  value,
  onChange,
  index,
}: {
  value: (number | null)[];
  onChange: (categories: (number | null)[]) => void;
  index: CategoryIndex;
}) {
  const choice = (id: number | null, content: ReactNode, className?: string): Choice => ({
    key: String(id),
    on: value.includes(id),
    toggle: () => onChange(toggle(value, id)),
    content,
    className,
  });
  const choices = [
    choice(
      null,
      <>
        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colorOf(null) }} />
        {s.common.uncategorized}
      </>,
    ),
    ...treeOf(index).map(({ category: c, depth }) =>
      choice(
        c.id,
        <>
          {depth === 1 && <span className="w-4 shrink-0 text-center leading-none">{c.emoji}</span>}
          <span className="truncate">{c.name}</span>
        </>,
        depth === 2 ? "ps-7" : depth >= 3 ? "ps-12" : undefined,
      ),
    ),
  ];
  return <Choices title={s.txTools.filter.categories} choices={choices} />;
}

/** Kind (which way the money went), and how much: From and To in shekels. */
export function AmountFilter({ view, onChange, onApply }: FilterProps & { onApply: (view: ListView) => void }) {
  const f = s.txTools.filter;
  const [min, setMin] = useState(view.amountMin === undefined ? "" : shekelText(view.amountMin));
  const [max, setMax] = useState(view.amountMax === undefined ? "" : shekelText(view.amountMax));
  const range = readAmountRange(min, max);
  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!range.problem) onApply({ ...view, amountMin: range.min, amountMax: range.max });
  };
  const field = (label: string, value: string, set: (value: string) => void) => (
    <label className={FIELD_LABEL}>
      <span>{label}</span>
      <span className="relative block">
        <span aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-sm">
          ₪
        </span>
        <Input
          dir="ltr"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          aria-invalid={range.problem !== undefined}
          onChange={(e) => set(e.target.value)}
          className="num h-8 ps-6 text-sm text-foreground"
        />
      </span>
    </label>
  );
  return (
    <>
      <Choices
        title={f.flow}
        choices={(Object.keys(FLOW_CHOICES) as FlowChoice[]).map((flow) => ({
          key: flow,
          on: view.flows.includes(flow),
          toggle: () => onChange({ ...view, flows: toggle(view.flows, flow) }),
          content: s.txTools.flows[flow],
        }))}
      />
      <form onSubmit={apply} className="border-t border-border p-2">
        <div className="pb-1.5 text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{f.amount}</div>
        <div className="flex gap-2">
          {field(f.amountFrom, min, setMin)}
          {field(f.amountTo, max, setMax)}
        </div>
        {range.problem ? (
          <Problem>{range.problem === "order" ? f.amountOrder : f.amountBad}</Problem>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">{f.amountHint}</p>
        )}
        <Button type="submit" className="mt-2.5 h-8 w-full rounded-lg" disabled={range.problem !== undefined}>
          {f.apply}
        </Button>
      </form>
    </>
  );
}
