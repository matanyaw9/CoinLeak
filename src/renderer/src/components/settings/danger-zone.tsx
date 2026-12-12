// Settings > Danger zone (spec 23, 56): delete everything CoinLeak keeps on
// this computer. Asks the user to type DELETE; main deletes the data folder's
// files and reloads the window. CoinLeak files elsewhere stay.

import { useEffect, useRef, useState } from "react";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { useShot } from "@/lib/shot";
import { Card, Label } from "@/components/common/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/misc";

const d = s.danger;

export function DangerZone() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const shot = useShot();
  // Demo screenshot aid: `?shot=danger` scrolls here, `?shot=delete-all` also opens the dialog.
  useEffect(() => {
    if (shot !== "danger" && shot !== "delete-all") return;
    const id = setTimeout(() => {
      ref.current?.scrollIntoView({ block: "end" });
      if (shot === "delete-all") setConfirming(true);
    }, 400);
    return () => clearTimeout(id);
  }, [shot]);

  /** Main reloads the window when it is done; on failure we stay and say so. */
  const wipe = () => {
    setBusy(true);
    call("data:wipeAll", undefined)
      .catch((e: unknown) => {
        showFailure(e, d.failed);
        setConfirming(false);
      })
      .finally(() => setBusy(false));
  };

  return (
    <div ref={ref}>
      <Card className="p-7">
        <Label>{d.title}</Label>
        <p className="mt-2 text-sm text-muted-foreground">{d.hint}</p>
        <div className="mt-5 rounded-2xl border border-destructive/30">
          <div className="flex items-center justify-between gap-6 px-4 py-3.5">
            <div className="min-w-0">
              <div className="text-sm font-medium">{d.allTitle}</div>
              <p className="mt-0.5 text-sm text-muted-foreground">{d.allBody}</p>
            </div>
            <Button variant="outline" size="sm" className="shrink-0 text-destructive" onClick={() => setConfirming(true)}>
              {d.allButton}
            </Button>
          </div>
        </div>
        {confirming && <ConfirmDialog busy={busy} onClose={() => setConfirming(false)} onConfirm={wipe} />}
      </Card>
    </div>
  );
}

/** Says what goes, that it is for good, and what disks may keep. The button waits for the typed word. */
function ConfirmDialog(props: { busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const [typed, setTyped] = useState("");
  const ready = typed.trim() === d.typeWord && !props.busy;
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-w-md p-7">
        <DialogTitle>{d.confirmAllTitle}</DialogTitle>
        <DialogDescription className="mt-2 leading-relaxed">{d.goesAll}</DialogDescription>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{d.noUndo}</p>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{d.disk}</p>
        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) props.onConfirm();
          }}
        >
          <label className="block text-sm" htmlFor="danger-confirm">
            {d.typeLabel(d.typeWord)}
          </label>
          <Input
            id="danger-confirm"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            className="mt-2"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={props.onClose}>
              {d.cancel}
            </Button>
            <Button type="submit" variant="destructive" disabled={!ready}>
              {d.confirm}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
