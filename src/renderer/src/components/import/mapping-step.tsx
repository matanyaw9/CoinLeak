// The first screen of a bank file import (spec 72): the first rows with a role
// picker above each column, how signs and dates are written, and whose
// account the file is.

import { PROVIDERS } from "@shared/providers";
import type { Account, AccountKind, ColumnMapping, FileProvider } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { useRoving } from "@/lib/roving";
import { accountLabel, lastDigits } from "@/components/common/chips";
import { Segmented } from "@/components/common/segmented";
import { Input } from "@/components/ui/misc";
import { ListPicker, type Option } from "./list-picker";
import { ROLES, setRole, type ImportForm, type NewAccount, type TableRead } from "./mapping-form";

const LABEL = "mb-1.5 block text-[13px] font-medium";
const w = s.importFile;

export function MappingStep({
  read,
  form,
  accounts,
  onChange,
  autoFocus,
}: {
  read: TableRead;
  form: ImportForm;
  accounts: Account[];
  onChange: (form: ImportForm) => void;
  /** Coming back from the preview: the focus goes to the first column. */
  autoFocus: boolean;
}) {
  const { mapping } = form;
  const setMapping = (next: ColumnMapping) => onChange({ ...form, mapping: next });

  return (
    <div className="space-y-5">
      <Columns read={read} mapping={mapping} onChange={setMapping} autoFocus={autoFocus} />

      <div className="flex flex-wrap gap-x-8 gap-y-4">
        {mapping.columns.includes("amount") && (
          <div>
            <p className={LABEL}>{w.outSign}</p>
            <Segmented
              label={w.outSign}
              value={mapping.outSign}
              onChange={(outSign) => setMapping({ ...mapping, outSign })}
              options={[
                { value: "negative", label: w.negative },
                { value: "positive", label: w.positive },
              ]}
            />
          </div>
        )}
        <div>
          <p className={LABEL}>{w.dateOrder}</p>
          <Segmented
            label={w.dateOrder}
            value={mapping.dateOrder}
            onChange={(dateOrder) => setMapping({ ...mapping, dateOrder })}
            options={[
              { value: "dmy", label: w.dmy },
              { value: "mdy", label: w.mdy },
            ]}
          />
        </div>
      </div>

      <AccountChoice form={form} accounts={accounts} onChange={onChange} />
    </div>
  );
}

/** The table: the pickers above it are one list, moved through with Left and Right. */
function Columns({
  read,
  mapping,
  onChange,
  autoFocus,
}: {
  read: TableRead;
  mapping: ColumnMapping;
  onChange: (mapping: ColumnMapping) => void;
  autoFocus: boolean;
}) {
  const { list, item } = useRoving(
    read.header.map((_, i) => i),
    { columns: read.header.length },
  );
  const options = ROLES.map((role) => ({ value: role, label: w.roles[role] }));
  return (
    <div>
      <p className={LABEL}>{w.columns}</p>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full border-collapse text-xs">
          <thead className="bg-muted/50">
            <tr ref={list}>
              {read.header.map((name, i) => {
                const role = mapping.columns[i] ?? "skip";
                return (
                  <th key={i} className="min-w-32 px-1.5 pt-1.5 text-start font-normal">
                    <ListPicker
                      label={w.columnPick(name || w.unnamed(i + 1))}
                      value={role}
                      options={options}
                      onSelect={(next) => onChange(setRole(mapping, i, next))}
                      roving={item(i)}
                      autoFocus={autoFocus && i === 0}
                      className={cn("w-full", role === "skip" ? "text-muted-foreground" : "border-primary bg-primary/10 font-medium")}
                    >
                      {w.roles[role]}
                    </ListPicker>
                  </th>
                );
              })}
            </tr>
            <tr>
              {read.header.map((name, i) => (
                <th key={i} dir="auto" className="max-w-52 truncate px-3 py-1.5 text-left font-semibold">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {read.sample.map((row, r) => (
              <tr key={r}>
                {row.map((cell, i) => (
                  <td
                    key={i}
                    dir="auto"
                    title={cell}
                    className={cn("max-w-52 truncate px-3 py-1.5 text-left", mapping.columns[i] === "skip" && "text-muted-foreground/60")}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AccountChoice({ form, accounts, onChange }: { form: ImportForm; accounts: Account[]; onChange: (form: ImportForm) => void }) {
  const options: Option<number | "new">[] = [
    ...accounts.map((a) => ({ value: a.id, label: <AccountName account={a} /> })),
    { value: "new" as const, label: w.newAccount },
  ];
  const chosen = accounts.find((a) => a.id === form.account);
  return (
    <div>
      <p className={LABEL}>{w.account}</p>
      <ListPicker label={w.account} value={form.account} options={options} onSelect={(account) => onChange({ ...form, account })} className="w-72">
        {chosen ? (
          <AccountName account={chosen} />
        ) : form.account === "new" ? (
          w.newAccount
        ) : (
          <span className="text-muted-foreground">{w.chooseAccount}</span>
        )}
      </ListPicker>
      {form.account === "new" && <NewAccountFields value={form.fresh} onChange={(fresh) => onChange({ ...form, fresh })} />}
    </div>
  );
}

/** "Everyday card ··4821", or "Discount ··4821" with no name of its own. */
export function AccountName({ account }: { account: Account }) {
  return (
    <>
      <bdi>{account.name ?? accountLabel(account).replace(` ${lastDigits(account)}`, "")}</bdi>{" "}
      <span className="num text-muted-foreground">··{lastDigits(account)}</span>
    </>
  );
}

function NewAccountFields({ value, onChange }: { value: NewAccount; onChange: (value: NewAccount) => void }) {
  const set = (patch: Partial<NewAccount>) => onChange({ ...value, ...patch });
  const providers: Option<FileProvider>[] = [
    ...PROVIDERS.filter((p) => p.kind === value.kind).map((p) => ({ value: p.id, label: p.name })),
    { value: "other", label: w.other },
  ];
  return (
    <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border border-border p-4">
      <label className="block">
        <span className={LABEL}>{w.name}</span>
        <Input dir="auto" maxLength={60} placeholder={w.namePlaceholder} value={value.name} onChange={(e) => set({ name: e.target.value })} />
      </label>
      <div>
        <span className={LABEL}>{w.kind}</span>
        <Segmented<AccountKind>
          label={w.kind}
          value={value.kind}
          // A company is a bank or a card company, so it is chosen again.
          onChange={(kind) => kind !== value.kind && set({ kind, provider: "other" })}
          options={[
            { value: "bank", label: w.bank },
            { value: "card", label: w.card },
          ]}
        />
      </div>
      <div>
        <span className={LABEL}>{w.provider}</span>
        <ListPicker label={w.provider} value={value.provider} options={providers} onSelect={(provider) => set({ provider })} className="w-full">
          {value.provider === "other" ? w.other : s.providers[value.provider].name}
        </ListPicker>
      </div>
      <label className="block">
        <span className={LABEL}>{w.number}</span>
        <Input dir="ltr" maxLength={40} className="num" value={value.number} onChange={(e) => set({ number: e.target.value })} />
      </label>
      <p className="col-span-2 -mt-1 text-xs text-muted-foreground">{w.numberHint}</p>
    </div>
  );
}
