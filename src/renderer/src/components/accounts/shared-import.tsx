// The import dialog for a Splitwise group (spec 65): who the user is, the
// group, a rate per foreign currency, a category for each of Splitwise's, and
// what the import will do, before anything is saved.

import { useState } from "react";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import type { Agorot, SharedFile, SharedGroup, SharedImportCounts } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { formatDateNumeric, ils } from "@/lib/format";
import { pathOf, type CategoryIndex } from "@/lib/categories";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/misc";
import { CategoryBubble } from "@/components/common/chips";
import { DateField } from "@/components/common/date-field";
import { CategoryPicker } from "@/components/transactions/category-picker";
import { InfoPoint } from "@/components/common/info-point";
import { useImportShared, useSharedPreview } from "./shared-actions";
import { GROUP_NAME_MAX, inputOf, isBadRate, isRefused, looksLikeOtherGroup, rateText, startForm, type SharedForm } from "./shared-form";

/** A file the user gave, read and checked by core. */
export interface OpenedFile {
  /** Counts up with every file, so each one gets a fresh form. */
  key: number;
  name: string;
  text: string;
  info: SharedFile;
}

const LABEL = "mb-1.5 block text-[13px] font-medium";

export function SharedImportDialog({
  file,
  groups,
  index,
  open,
  onOpenChange,
}: {
  file: OpenedFile | null;
  groups: SharedGroup[];
  index: CategoryIndex;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" closeLabel={s.shared.cancel}>
        {file && open && <Form key={file.key} file={file} groups={groups} index={index} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function Form({ file, groups, index, onDone }: { file: OpenedFile; groups: SharedGroup[]; index: CategoryIndex; onDone: () => void }) {
  const [form, setForm] = useState<SharedForm>(() => startForm(file.info, file.name, groups));
  const set = (patch: Partial<SharedForm>) => setForm((f) => ({ ...f, ...patch }));
  const input = inputOf(form, file.info, file.text);
  const preview = useSharedPreview(input, file.key);
  const save = useImportShared();
  const navigate = useNavigate();
  const known = groups.some((g) => g.name === form.group.trim());

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input) return;
    save.mutate(input, {
      onSuccess: (done) => {
        toast.success(s.shared.imported(form.group.trim()), {
          description: s.shared.importedBody(done.added, done.changed, done.removed, done.paybacks),
          action: { label: s.shared.show, onClick: () => void navigate(`/transactions?account=${done.accountId}`) },
        });
        onDone();
      },
    });
  };

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-col">
      <div className="px-7 pt-7">
        <DialogTitle>{s.shared.importTitle}</DialogTitle>
        <DialogDescription className="mt-1.5">{s.shared.importBody}</DialogDescription>
      </div>

      <div className="mt-5 min-h-0 flex-1 space-y-5 overflow-y-auto px-7 pb-2">
        <fieldset>
          <legend className={LABEL}>{s.shared.whoAreYou}</legend>
          <div className="flex flex-wrap gap-2">
            {file.info.people.map((name) => (
              <label
                key={name}
                className={cn(
                  "cursor-pointer rounded-full border px-3 py-1.5 text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring/50",
                  form.me === name ? "border-primary bg-primary/10 font-medium" : "border-input bg-card hover:bg-accent",
                )}
              >
                <input type="radio" name="me" className="sr-only" checked={form.me === name} onChange={() => set({ me: name })} />
                <span dir="auto">{name}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="block">
          <span className={LABEL}>{s.shared.groupName}</span>
          <Input dir="auto" className="h-10" maxLength={GROUP_NAME_MAX} value={form.group} onChange={(e) => set({ group: e.target.value })} />
          <span className="mt-1.5 block text-xs text-muted-foreground">{known ? s.shared.groupKnown : s.shared.groupNew}</span>
        </label>

        {file.info.bankStart === null && (
          <div>
            <span className={LABEL}>{s.shared.startDate}</span>
            <DateField value={form.startDate} onChange={(startDate) => set({ startDate })} label={s.shared.startDate} className="max-w-48" />
            <p className="mt-1.5 text-xs text-muted-foreground">{s.shared.startDateHint}</p>
          </div>
        )}

        {file.info.currencies.length > 0 && (
          <div>
            <p className={LABEL}>{s.shared.rates}</p>
            <div className="space-y-2">
              {file.info.currencies.map(({ currency, autoRate }) => (
                <RateInput
                  key={currency}
                  currency={currency}
                  autoRate={autoRate}
                  value={form.rates[currency] ?? ""}
                  onChange={(text) => set({ rates: { ...form.rates, [currency]: text } })}
                />
              ))}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">{s.shared.ratesHint}</p>
          </div>
        )}

        <div>
          <p className={LABEL}>{s.shared.categories}</p>
          <p className="mb-2 text-xs text-muted-foreground">{s.shared.categoriesHint}</p>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {file.info.categories.map(({ name }) => {
              const id = form.categories[name] ?? null;
              const category = id === null ? undefined : index.byId.get(id);
              return (
                <li key={name} className="flex items-center gap-3 py-1.5 ps-3.5 pe-1.5">
                  <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
                  <CategoryPicker
                    index={index}
                    value={id}
                    onSelect={(c) => set({ categories: { ...form.categories, [name]: c?.kind === "expense" ? c.id : null } })}
                    triggerClassName="flex h-9 w-60 shrink-0 items-center gap-2 rounded-lg px-2.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
                  >
                    {category && <CategoryBubble category={category} size={20} />}
                    <span className={cn("min-w-0 flex-1 truncate text-start", !category && "text-muted-foreground")}>
                      {category ? pathOf(index, category) : s.shared.fallback}
                    </span>
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                  </CategoryPicker>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="border-t border-border px-7 pt-4 pb-6">
        <div aria-live="polite" className="min-h-10 text-sm">
          {input && preview.data ? <Preview counts={preview.data} /> : <p className="text-muted-foreground">{s.shared.previewWaiting}</p>}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onDone}>
            {s.shared.cancel}
          </Button>
          <Button type="submit" disabled={!input || !preview.data || isRefused(preview.data) || save.isPending}>
            {s.shared.import}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** "₪300 added to your spending, ₪200 taken off. ₪100 more spending in total." */
export function SharedEffect({ adds, comesOff }: { adds: Agorot; comesOff: Agorot }) {
  const change = adds - comesOff;
  return (
    <>
      {s.shared.effect(ils(adds), ils(comesOff))} <span className="font-medium text-foreground">{s.shared.effectTotal(change, ils(Math.abs(change)))}</span>
    </>
  );
}

function Preview({ counts }: { counts: SharedImportCounts }) {
  const w = s.shared.preview;
  const left = [
    counts.beforeStart > 0 && w.beforeStart(counts.beforeStart, formatDateNumeric(counts.startDate)),
    counts.notInvolving > 0 && w.notInvolving(counts.notInvolving),
    counts.beforeHistory > 0 && w.beforeHistory(counts.beforeHistory),
  ].filter((line) => line !== false);
  const warning = counts.alreadyIn !== null ? w.alreadyIn(counts.alreadyIn) : counts.older ? w.older : looksLikeOtherGroup(counts) ? w.otherGroup : null;
  return (
    <>
      <p className="font-medium">{w.main(counts.added, counts.changed, counts.removed, counts.same)}</p>
      {counts.adds + counts.comesOff > 0 && !isRefused(counts) && (
        <>
          <p className="mt-1 text-pretty">
            <SharedEffect adds={counts.adds} comesOff={counts.comesOff} />{" "}
            <InfoPoint label={w.whyLabel}>
              <p>{w.adds(counts.paidByOthers, ils(counts.adds))}</p>
              <p>{w.comesOff(counts.paidByMe, ils(counts.comesOff))}</p>
              <p className="text-muted-foreground">{w.why}</p>
            </InfoPoint>
          </p>
          {counts.splitwise && (
            <p className="mt-0.5 flex items-center gap-1 text-muted-foreground">
              {w.balance(counts.splitwise.balance, ils(Math.abs(counts.splitwise.balance)))}
              <InfoPoint label={w.balanceLabel}>
                <p>{w.balanceWhy}</p>
                {counts.splitwise.before !== 0 && <p>{w.balanceBefore(counts.splitwise.before, ils(Math.abs(counts.splitwise.before)))}</p>}
                {counts.splitwise.paybacks !== 0 && <p>{w.balancePaybacks(counts.splitwise.paybacks, ils(Math.abs(counts.splitwise.paybacks)))}</p>}
              </InfoPoint>
            </p>
          )}
        </>
      )}
      {counts.waiting > 0 && <p className="mt-0.5 text-muted-foreground">{w.waiting(counts.waiting)}</p>}
      {left.length > 0 && (
        <p className="mt-0.5 flex items-center gap-1 text-muted-foreground">
          {w.notCounted(counts.beforeStart + counts.notInvolving + counts.beforeHistory)}
          <InfoPoint label={w.notCountedLabel}>
            {left.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </InfoPoint>
        </p>
      )}
      {warning && (
        <p className="mt-2 flex items-start gap-2 rounded-lg bg-status-heads-up/14 px-3 py-2 text-xs">
          <TriangleAlert className="mt-px size-3.5 shrink-0 text-status-heads-up" />
          {warning}
        </p>
      )}
    </>
  );
}

/** "1 CHF = [4.2] shekels". Left empty, it shows the rate of the user's own purchases, which is then used. */
export function RateInput({
  currency,
  autoRate,
  value,
  onChange,
  onBlur,
}: {
  currency: string;
  autoRate: number | null;
  value: string;
  onChange: (text: string) => void;
  onBlur?: () => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="num">{s.shared.rateFrom(currency)}</span>
      <Input
        dir="ltr"
        inputMode="decimal"
        placeholder={autoRate === null ? "0.00" : rateText(autoRate)}
        aria-invalid={isBadRate(value)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        className="h-9 w-24 num"
      />
      <span>{s.shared.rateTo}</span>
      {autoRate !== null && value.trim() === "" && <span className="text-xs text-muted-foreground">{s.shared.rateAuto}</span>}
    </label>
  );
}
