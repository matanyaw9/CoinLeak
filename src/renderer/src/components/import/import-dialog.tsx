// The import dialog for a bank's own file (spec 72): match the columns, then
// see what would happen, then Import. A file laid out like an earlier one
// opens on the preview.

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Account, BankFile, BankFileImported, BankFileInput } from "@shared/types";
import { s } from "@/strings";
import { ApiError, call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { refreshLedger } from "@/lib/query-keys";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { missing, startForm, startsOnPreview, targetOf, type ImportForm, type TableRead } from "./mapping-form";
import { AccountName, MappingStep } from "./mapping-step";
import { PreviewStep } from "./preview-step";

const w = s.importFile;

/** A file the user gave, read by main. */
export interface OpenedBankFile {
  /** Counts up with every file, so each one gets a fresh form. */
  key: number;
  file: BankFile;
  read: TableRead;
  /** Screenshots: the preview of this choice. */
  preset?: ImportForm;
}

interface Props {
  opened: OpenedBankFile | null;
  accounts: Account[] | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (done: BankFileImported) => void;
}

export function ImportDialog({ opened, accounts, open, onOpenChange, onImported }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl" closeLabel={w.cancel}>
        {opened && accounts && open && (
          <Form key={opened.key} opened={opened} accounts={accounts} onClose={() => onOpenChange(false)} onImported={onImported} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Form({
  opened,
  accounts,
  onClose,
  onImported,
}: {
  opened: OpenedBankFile;
  accounts: Account[];
  onClose: () => void;
  onImported: (done: BankFileImported) => void;
}) {
  const { file, read } = opened;
  const [form, setForm] = useState<ImportForm>(() => opened.preset ?? startForm(read, accounts));
  const [step, setStep] = useState<"map" | "preview">(() => (opened.preset || startsOnPreview(read, form) ? "preview" : "map"));
  const [cameBack, setCameBack] = useState(false);

  const target = targetOf(form);
  const needed = missing(form);
  const input: BankFileInput | null = target && needed.length === 0 ? { ...file, mapping: form.mapping, account: target } : null;
  const preview = useQuery({
    // The file's bytes stay out of the key.
    queryKey: ["import:preview", opened.key, form.mapping, target],
    queryFn: () => call("import:preview", input as BankFileInput),
    enabled: step === "preview" && input !== null,
    staleTime: 0,
    gcTime: 0,
  });

  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (args: BankFileInput) => call("import:run", args),
    onSettled: () => refreshLedger(client),
    onError: (e) => showFailure(e, w.failed.import),
  });

  // The button pressed to get here is gone, so the focus goes to Import: Enter imports.
  const importButton = useRef<HTMLButtonElement>(null);
  const changeButton = useRef<HTMLButtonElement>(null);
  const data = step === "preview" ? preview.data : undefined;
  const nothing = data !== undefined && data.added + data.completed === 0;
  useEffect(() => {
    if (data) (nothing ? changeButton : importButton).current?.focus();
  }, [data, nothing]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input) return;
    if (step === "map") return setStep("preview");
    if (!data || nothing) return;
    save.mutate(input, {
      onSuccess: (done) => {
        onClose();
        onImported(done);
      },
    });
  };

  const account = accounts.find((a) => a.id === form.account);
  return (
    <form onSubmit={submit} className="flex min-h-0 flex-col">
      <div className="px-7 pt-7">
        <DialogTitle>{w.title}</DialogTitle>
        <DialogDescription className="mt-1.5 pe-6">{step === "map" ? w.mapBody : w.previewBody}</DialogDescription>
      </div>

      <div className="mt-5 min-h-0 flex-1 overflow-y-auto px-7 pb-4" aria-live={step === "preview" ? "polite" : "off"}>
        {step === "map" ? (
          <MappingStep read={read} form={form} accounts={accounts} onChange={setForm} autoFocus={cameBack} />
        ) : data ? (
          <PreviewStep
            preview={data}
            fileName={file.name}
            account={account ? <AccountName account={account} /> : <NewName name={form.fresh.name} number={form.fresh.number} />}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            {preview.error ? (preview.error instanceof ApiError ? preview.error.message : w.failed.preview) : w.looking}
          </p>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-border px-7 pt-4 pb-6">
        {step === "preview" ? (
          <Button
            ref={changeButton}
            type="button"
            variant="outline"
            onClick={() => {
              setCameBack(true);
              setStep("map");
            }}
          >
            {w.changeColumns}
          </Button>
        ) : (
          <p role="status" className="min-w-0 text-xs text-muted-foreground">
            {needed.length > 0 && w.stillNeeded(needed.map((m) => w.missing[m]).join(", "))}
          </p>
        )}
        <Button type="button" variant="ghost" className="ms-auto" onClick={onClose}>
          {w.cancel}
        </Button>
        {step === "map" ? (
          // Keyed, so the preview's button is a new one and a held Enter cannot press it.
          <Button key="preview" type="submit" disabled={needed.length > 0}>
            {w.preview}
          </Button>
        ) : (
          <Button key="import" ref={importButton} type="submit" disabled={!data || nothing || save.isPending}>
            {w.import}
          </Button>
        )}
      </div>
    </form>
  );
}

/** The account about to be made, written like the ones already there. */
function NewName({ name, number }: { name: string; number: string }) {
  return (
    <>
      <bdi>{name}</bdi> <span className="num text-muted-foreground">··{number.replace(/\D/g, "").slice(-4)}</span>
    </>
  );
}
