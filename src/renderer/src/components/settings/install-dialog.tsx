// "Install CoinLeak?" (spec 58): asked once on the first run of an AppImage,
// and again from Settings. Enter installs, Esc is Not now.

import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { InstallProblem } from "@shared/types";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { queryKey } from "@/lib/query-keys";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useInstallState } from "./use-install";

const t = s.install;

export function InstallDialog({ onClose, onNotNow }: { onClose: () => void; onNotNow: () => void }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<InstallProblem | null>(null);

  const install = () => {
    setBusy(true);
    call("install:run", undefined)
      .then((result) => {
        if (result.problem) {
          setProblem(result.problem);
          setBusy(false);
        } else if (!result.restarting) {
          // Restarting closes the window by itself.
          toast.success(t.done);
          void client.invalidateQueries({ queryKey: queryKey("install:state") });
          onClose();
        }
      })
      .catch((e: unknown) => {
        showFailure(e, t.failed);
        setBusy(false);
      });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onNotNow()}>
      <DialogContent className="max-w-md p-7">
        <DialogTitle>{t.title}</DialogTitle>
        <DialogDescription className="mt-3 leading-relaxed">
          {t.bodyStart}
          <code className="font-mono text-[13px] text-foreground">{t.folder}</code>
          {t.bodyEnd}
        </DialogDescription>
        {problem && (
          <p role="alert" className="mt-3 text-sm leading-relaxed text-destructive">
            {t.problems[problem]}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onNotNow}>
            {t.notNow}
          </Button>
          <Button disabled={busy} onClick={install}>
            {t.install}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The first-run question, over whatever screen is up. `children` wait until there is none to ask. */
export function InstallPrompt({ children }: { children?: ReactNode }) {
  const state = useInstallState();
  const [answered, setAnswered] = useState(false);
  if (state === undefined) return null;
  if (answered || state.kind !== "appImage" || !state.ask) return children;
  return (
    <InstallDialog
      onClose={() => setAnswered(true)}
      onNotNow={() => {
        setAnswered(true);
        call("install:decline", undefined).catch(() => undefined);
      }}
    />
  );
}
