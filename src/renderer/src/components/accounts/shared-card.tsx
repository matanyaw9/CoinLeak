// Shared expenses on the Finance accounts page (spec 65): drop a Splitwise
// export or choose one, and a line per group with what the user owes or is
// owed, its exchange rates, and Remove. The file is read here; its path never
// leaves the window.

import { useCallback, useEffect, useRef, useState } from "react";
import { FileUp, Users } from "lucide-react";
import { toast } from "sonner";
import type { SharedGroup } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { call } from "@/lib/api";
import { indexCategories } from "@/lib/categories";
import { useCategories } from "@/lib/hooks";
import { showFailure } from "@/lib/failure";
import { formatForeign, formatRelative } from "@/lib/format";
import { useShot } from "@/lib/shot";
import { Card } from "@/components/common/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useRemoveShared, useSetSharedRate, useSharedGroups } from "./shared-actions";
import { FILE_MAX_BYTES, isBadRate, parseRate, rateText } from "./shared-form";
import { RateInput, SharedImportDialog, type OpenedFile } from "./shared-import";
import { SHOT_FILE } from "./shared-shot";

export function SharedCard() {
  const groups = useSharedGroups();
  const categories = useCategories();
  const chooser = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<OpenedFile | null>(null);
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const [removing, setRemoving] = useState<SharedGroup | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);

  const openText = useCallback(async (name: string, text: string) => {
    try {
      const info = await call("shared:read", { text });
      setFile((last) => ({ key: (last?.key ?? 0) + 1, name, text, info }));
      setOpen(true);
    } catch (e) {
      showFailure(e, s.shared.failed.read);
    }
  }, []);
  const openFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > FILE_MAX_BYTES) {
      toast.error(s.shared.failed.tooBig);
      return;
    }
    try {
      await openText(chosen.name, await chosen.text());
    } catch (e) {
      showFailure(e, s.shared.failed.read);
    }
  };

  const shot = useShot();
  const ready = groups.isSuccess && categories.isSuccess;
  useEffect(() => {
    if (!ready || !shot?.startsWith("shared")) return;
    const id = setTimeout(() => {
      card.current?.scrollIntoView({ block: "center" });
      if (shot === "shared-import") void openText(SHOT_FILE.name, SHOT_FILE.text);
    }, 400);
    return () => clearTimeout(id);
  }, [shot, ready, openText]);

  if (!groups.data || !categories.data) return null;
  return (
    <div
      ref={card}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void openFile(e.dataTransfer.files[0]);
      }}
    >
      <Card className={cn("p-0 transition-colors", over && "border-primary bg-primary/[0.06]")}>
        <div className="flex items-center gap-4 p-6">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/12 text-primary">
            <Users className="size-5" strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[17px] font-medium">{s.shared.title}</p>
            <p className="text-sm text-muted-foreground">{over ? s.shared.drop : s.shared.body}</p>
          </div>
          <Button variant="outline" className="shrink-0" onClick={() => chooser.current?.click()}>
            <FileUp />
            {s.shared.choose}
          </Button>
          <input
            ref={chooser}
            type="file"
            accept=".csv,text/csv"
            tabIndex={-1}
            aria-hidden
            className="hidden"
            onChange={(e) => {
              void openFile(e.target.files?.[0]);
              // Choosing the same file again must ask again.
              e.target.value = "";
            }}
          />
        </div>
        {groups.data.length > 0 ? (
          <>
            <ul className="divide-y divide-border border-t border-border">
              {groups.data.map((g) => (
                <GroupLine
                  key={g.accountId}
                  group={g}
                  onRemove={() => {
                    setRemoving(g);
                    setRemoveOpen(true);
                  }}
                />
              ))}
            </ul>
            <p className="border-t border-border px-6 py-3 text-xs text-muted-foreground">{s.shared.settleHint}</p>
          </>
        ) : (
          <p className="border-t border-border px-6 py-3 text-sm text-muted-foreground">{s.shared.howTo}</p>
        )}
      </Card>
      <SharedImportDialog file={file} groups={groups.data} index={indexCategories(categories.data)} open={open} onOpenChange={setOpen} />
      {removing && <RemoveDialog group={removing} open={removeOpen} onOpenChange={setRemoveOpen} />}
    </div>
  );
}

function GroupLine({ group, onRemove }: { group: SharedGroup; onRemove: () => void }) {
  const foreign = group.currencies.filter((c) => c.currency !== "ILS");
  return (
    <li className="px-6 py-4">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p dir="auto" className="truncate text-start text-[15px] font-medium">
            {group.name}
          </p>
          <p className="text-xs text-muted-foreground">
            {s.shared.groupLine(group.rowCount, formatRelative(group.importedAt))}
          </p>
          {group.matched + group.asking > 0 && (
            <p className="text-xs text-muted-foreground">{s.shared.matchLine(group.matched, group.asking)}</p>
          )}
        </div>
        <div className="shrink-0 text-end text-sm">
          {group.currencies.map((c) => (
            <p key={c.currency} className={cn(c.balance > 0 ? "text-status-on-track" : c.balance === 0 && "text-muted-foreground")}>
              {s.shared.balance(c.balance, formatForeign(c.balance, c.currency))}
            </p>
          ))}
        </div>
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <div className="space-y-2">
          {foreign.map((c) => (
            <GroupRate key={`${c.currency}-${c.rate}`} accountId={group.accountId} currency={c.currency} rate={c.rate} autoRate={c.autoRate} waiting={c.waiting} />
          ))}
        </div>
        <Button variant="ghost" size="xs" className="-me-2 shrink-0 text-muted-foreground" onClick={onRemove}>
          {s.shared.remove}
        </Button>
      </div>
    </li>
  );
}

/** Saved on Enter or when leaving the box; emptying it goes back to the user's own purchases. */
function GroupRate({ accountId, currency, rate, autoRate, waiting }: { accountId: number; waiting: number } & Pick<SharedGroup["currencies"][number], "currency" | "rate" | "autoRate">) {
  const [text, setText] = useState(rateText(rate));
  const setRate = useSetSharedRate();
  const save = () => {
    const next = text.trim() === "" ? null : parseRate(text);
    if (isBadRate(text) || next === rate || setRate.isPending) return;
    setRate.mutate(
      { accountId, currency, rate: next },
      { onSuccess: () => toast.success(s.shared.rateSaved(currency)), onError: () => setText(rateText(rate)) },
    );
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="flex flex-wrap items-center gap-x-3 gap-y-1"
    >
      <RateInput currency={currency} autoRate={autoRate} value={text} onChange={setText} onBlur={save} />
      {waiting > 0 && <span className="rounded-full bg-status-heads-up/14 px-2 py-0.5 text-xs">{s.shared.waiting(waiting)}</span>}
    </form>
  );
}

function RemoveDialog({ group, open, onOpenChange }: { group: SharedGroup; open: boolean; onOpenChange: (open: boolean) => void }) {
  const remove = useRemoveShared();
  const confirm = () =>
    remove.mutate(group.accountId, {
      onSuccess: () => {
        toast.success(s.shared.removed(group.name));
        onOpenChange(false);
      },
    });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-7">
        <DialogTitle>{s.shared.removeTitle(group.name)}</DialogTitle>
        <DialogDescription className="mt-2 leading-relaxed text-pretty">{s.shared.removeBody(group.rowCount)}</DialogDescription>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {s.shared.cancel}
          </Button>
          <Button variant="destructive" disabled={remove.isPending} onClick={confirm}>
            {s.shared.removeConfirm}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
