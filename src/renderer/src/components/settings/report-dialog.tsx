// The Troubleshooting report (spec 47, F101): main builds the text, this shows
// all of it to read, then Copy, Save as file, or Send report (spec 71), which
// opens its own dialog: nothing is sent from this one.

import { useEffect, useState } from "react";
import { Copy, Save, Send } from "lucide-react";
import { toast } from "sonner";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { hashParam } from "@/lib/shot";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { savedFileToast } from "@/components/common/saved-file-toast";
import { SendReportDialog } from "@/components/common/send-report-dialog";

const r = s.report;

type Report = { state: "loading" } | { state: "failed" } | { state: "ready"; text: string };

export function ReportDialog({ onClose }: { onClose: () => void }) {
  const [report, setReport] = useState<Report>({ state: "loading" });
  // Demo screenshot aid: `?shot=report&send=1` opens straight on Send report.
  const [sending, setSending] = useState(() => hashParam("send") === "1");

  // Built again after Send report closes: Copy and Save use main's newest one.
  useEffect(() => {
    if (sending) return;
    let current = true;
    call("diag:report", undefined)
      .then((res) => current && setReport({ state: "ready", text: res.text }))
      .catch(() => current && setReport({ state: "failed" }));
    return () => {
      current = false;
    };
  }, [sending]);

  const ready = report.state === "ready";

  const copy = () => {
    call("diag:copy", undefined)
      .then(() => toast.success(r.copied))
      .catch((e: unknown) => showFailure(e, r.copyFailed));
  };

  const save = () => {
    call("diag:save", undefined)
      .then((saved) => saved && savedFileToast(r.saved(saved.fileName)))
      .catch((e: unknown) => showFailure(e, r.saveFailed));
  };

  if (sending) return <SendReportDialog onClose={() => setSending(false)} />;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl p-7" closeLabel={r.close}>
        <DialogTitle>{r.title}</DialogTitle>
        <DialogDescription className="mt-2">{r.intro}</DialogDescription>
        <div className="mt-4">
          {report.state === "ready" ? (
            <textarea
              readOnly
              aria-label={r.boxLabel}
              value={report.text}
              spellCheck={false}
              className="h-80 w-full resize-none overflow-auto rounded-xl border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed whitespace-pre outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            />
          ) : (
            <div className="flex h-80 items-center justify-center rounded-xl border border-border bg-muted/40 text-sm text-muted-foreground">
              {report.state === "loading" ? r.loading : r.failed}
            </div>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {r.close}
          </Button>
          <Button variant="outline" disabled={!ready} onClick={save}>
            <Save />
            {r.save}
          </Button>
          <Button variant="outline" disabled={!ready} onClick={() => setSending(true)}>
            <Send />
            {s.sendReport.button}
          </Button>
          <Button disabled={!ready} onClick={copy}>
            <Copy />
            {r.copy}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
