// Send report (spec 71): shows the whole text that will go, takes an optional
// note, and sends only on the Send button (or Ctrl+Enter). Main builds the
// text and posts it; the window sends it the note and nothing else.

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Save, Send } from "lucide-react";
import { ERROR_MESSAGES } from "@shared/errors";
import { s } from "@/strings";
import { ApiError, call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { isMac, keyFor } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { savedFileToast } from "./saved-file-toast";

const r = s.sendReport;
const MAX_NOTE = 1000;
/** Main refuses another send for this long. */
const WAIT_SECONDS = 60;

type Report = { state: "loading" } | { state: "failed" } | { state: "ready"; text: string; canSend: boolean };
type Sent = { state: "idle" } | { state: "sending" } | { state: "sent"; id: number } | { state: "failed"; message: string };

const BOX = "w-full resize-none rounded-xl border border-border p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

/** Plain Enter never sends: only a focused button takes it. Ctrl+Enter is the dialog's OK, which is Send. */
const isPlainEnter = (e: KeyboardEvent) => e.key === "Enter" && !e.ctrlKey && !e.metaKey;

/** In a text box it stays there (a new line), before the dialog hears it. */
const holdInBox = (e: KeyboardEvent) => {
  if (isPlainEnter(e)) e.stopPropagation();
};

const holdOnCard = (e: KeyboardEvent) => {
  if (isPlainEnter(e) && !(e.target as Element).closest("button, textarea")) e.preventDefault();
};

export function SendReportDialog({ onClose }: { onClose: () => void }) {
  const [report, setReport] = useState<Report>({ state: "loading" });
  const [sent, setSent] = useState<Sent>({ state: "idle" });
  const [note, setNote] = useState("");
  // The dialog focuses it, not autoFocus, so closing gives focus back to where it was.
  const noteBox = useRef<HTMLTextAreaElement>(null);
  // Seconds main still refuses a send.
  const [wait, setWait] = useState(0);

  useEffect(() => {
    let current = true;
    call("diag:report", undefined)
      .then((res) => {
        if (!current) return;
        setReport({ state: "ready", text: res.text, canSend: res.canSend });
        setWait(res.waitSeconds);
      })
      .catch(() => current && setReport({ state: "failed" }));
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait(0), wait * 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const sending = sent.state === "sending";
  const canSend = report.state === "ready" && report.canSend && wait === 0 && !sending;

  const send = () => {
    setSent({ state: "sending" });
    call("diag:send", { note })
      .then(({ id }) => setSent({ state: "sent", id }))
      .catch((e: unknown) => {
        setSent({ state: "failed", message: e instanceof ApiError ? e.message : ERROR_MESSAGES.REPORT_SEND_FAILED });
        setWait(WAIT_SECONDS);
      });
  };

  const save = () => {
    call("diag:save", undefined)
      .then((saved) => saved && savedFileToast(s.report.saved(saved.fileName)))
      .catch((e: unknown) => showFailure(e, s.report.saveFailed));
  };

  // Why Send is greyed out, when it is not simply on its way.
  const why = report.state === "ready" && !report.canSend ? r.notSetUp : wait > 0 && sent.state !== "failed" ? r.wait : null;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(sent.state === "sent" ? "max-w-md" : "max-w-3xl")}
        closeLabel={r.close}
        onKeyDown={holdOnCard}
        initialFocus={noteBox}
      >
        <div className="overflow-y-auto p-7">
          <DialogTitle>{r.title}</DialogTitle>
          {sent.state === "sent" ? (
            <>
              <div role="status" className="mt-3 text-sm">
                <p className="font-medium">{r.sent}</p>
                <p className="mt-1 text-muted-foreground">{r.number(sent.id)}</p>
              </div>
              <div className="mt-5 flex justify-end">
                <Button autoFocus onClick={onClose}>
                  {r.close}
                </Button>
              </div>
            </>
          ) : (
            <>
              <DialogDescription className="mt-2">{r.intro}</DialogDescription>
              {report.state === "ready" ? (
                <textarea
                  readOnly
                  aria-label={r.reportLabel}
                  value={report.text}
                  spellCheck={false}
                  onKeyDown={holdInBox}
                  className={cn(BOX, "mt-4 h-56 overflow-auto bg-muted/40 font-mono text-xs leading-relaxed whitespace-pre")}
                />
              ) : (
                <div className="mt-4 flex h-56 items-center justify-center rounded-xl border border-border bg-muted/40 text-sm text-muted-foreground">
                  {report.state === "loading" ? s.report.loading : s.report.failed}
                </div>
              )}
              <div className="mt-4 flex items-baseline justify-between gap-4">
                <label htmlFor="report-note" className="text-sm font-medium">
                  {r.noteLabel}
                </label>
                <span className="text-xs text-muted-foreground">{r.noteHint(keyFor("dialogSubmit", isMac()))}</span>
              </div>
              <textarea
                ref={noteBox}
                id="report-note"
                dir="auto"
                rows={3}
                maxLength={MAX_NOTE}
                value={note}
                disabled={sending}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={holdInBox}
                className={cn(BOX, "mt-1.5 bg-background text-sm")}
              />
              {sent.state === "failed" && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                  {sent.message}
                </p>
              )}
              <div className="mt-5 flex items-center justify-end gap-2">
                <p role="status" className="me-auto text-sm text-muted-foreground">
                  {why}
                </p>
                <Button variant="ghost" onClick={onClose}>
                  {sending ? r.close : r.cancel}
                </Button>
                {sent.state === "failed" && (
                  <Button variant="outline" onClick={save}>
                    <Save />
                    {s.report.save}
                  </Button>
                )}
                <Button disabled={!canSend} onClick={send}>
                  <Send />
                  {sending ? r.sending : r.send}
                </Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
