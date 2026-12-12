// Settings > Install and uninstall (spec 58): where this copy of CoinLeak
// stands, and the uninstall dialog, which lists exactly what will be removed.

import { useEffect, useRef, useState } from "react";
import type { InstallState } from "@shared/types";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { useShot } from "@/lib/shot";
import { Card, Label } from "@/components/common/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/misc";
import { InstallDialog } from "./install-dialog";
import { useInstallState } from "./use-install";

const t = s.install;

type AppImageState = Extract<InstallState, { kind: "appImage" }>;

export function InstallSection() {
  const state = useInstallState();
  const shot = useShot();
  const [open, setOpen] = useState<"install" | "uninstall" | null>(shot === "uninstall" ? "uninstall" : null);
  const ref = useRef<HTMLDivElement>(null);
  const shown = state !== undefined && state.kind !== "none";

  // Demo screenshot aid: `?shot=install-settings` (or `install-dev`, not faked) scrolls here, once the cards above have loaded.
  useEffect(() => {
    if ((shot !== "install-settings" && shot !== "install-dev") || !shown) return;
    const id = setTimeout(() => ref.current?.scrollIntoView({ block: "center" }), 800);
    return () => clearTimeout(id);
  }, [shot, shown]);

  if (!state || state.kind === "none") return null;
  const installed = state.kind === "appImage" && state.installed;
  const close = () => setOpen(null);

  return (
    <div ref={ref}>
      <Card className="p-7">
        <Label>{t.section}</Label>
        {state.kind === "dev" ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {t.devStart}
            <code className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[13px]">{t.devCommand}</code>
            {t.devEnd}
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-muted-foreground">
              {state.kind === "windows" ? t.windowsHint : installed ? t.installed : t.notInstalled}
            </p>
            <div className="mt-4">
              {state.kind === "appImage" && !installed ? (
                <Button variant="outline" size="sm" onClick={() => setOpen("install")}>
                  {t.install}
                </Button>
              ) : (
                <Button variant="outline" size="sm" className="text-destructive" onClick={() => setOpen("uninstall")}>
                  {t.uninstallButton}
                </Button>
              )}
            </div>
          </>
        )}
      </Card>
      {open === "install" && <InstallDialog onClose={close} onNotNow={close} />}
      {open === "uninstall" && <UninstallDialog files={state.kind === "appImage" ? state : null} onClose={close} />}
    </div>
  );
}

/**
 * For the AppImage, `files` names what goes; on Windows it is null and
 * Windows' own uninstaller takes over. Focus starts on Cancel, and only
 * Ctrl+Enter or Enter on Uninstall itself uninstalls (spec 31).
 */
function UninstallDialog({ files, onClose }: { files: AppImageState | null; onClose: () => void }) {
  const [deleteData, setDeleteData] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);

  /** When it works, main says so and quits. */
  const uninstall = () => {
    setBusy(true);
    setUnsaved(false);
    call("install:uninstall", { deleteData })
      .then((result) => {
        if (result.problem === null) return;
        setUnsaved(true);
        setBusy(false);
      })
      .catch((e: unknown) => {
        showFailure(e, t.uninstallFailed);
        setBusy(false);
      });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-xl p-7" initialFocus={cancel}>
        <DialogTitle>{t.confirmTitle}</DialogTitle>
        {files ? (
          <div className="mt-4 min-h-0 overflow-y-auto">
            <DialogDescription>{t.removes}</DialogDescription>
            <Paths files={files} />
            <p className="mt-4 text-sm">{t.filesStay}</p>
            <PathList paths={files.fileFolders} />
            <label className="mt-4 flex items-start gap-3 px-0.5 text-sm">
              <Checkbox className="mt-0.5" checked={deleteData} onClick={() => setDeleteData(!deleteData)} aria-label={t.deleteData} />
              <span className="min-w-0">
                {t.deleteData}
                <PathList paths={files.dataFolders} />
              </span>
            </label>
            {unsaved && (
              <p role="alert" className="mt-3 text-sm leading-relaxed text-destructive">
                {t.unsaved}
              </p>
            )}
          </div>
        ) : (
          <DialogDescription className="mt-3 leading-relaxed">{t.windowsBody}</DialogDescription>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <Button ref={cancel} variant="ghost" disabled={busy} onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="destructive" disabled={busy} onClick={uninstall}>
            {t.confirm}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const GROUPS = ["app", "entry", "icons", "fileType"] as const;

function Paths({ files }: { files: AppImageState }) {
  return (
    <dl className="mt-2 space-y-2 rounded-2xl border border-border px-4 py-3">
      {GROUPS.filter((group) => files.remove[group].length > 0).map((group) => (
        <div key={group}>
          <dt className="text-xs font-medium">{t.groups[group]}</dt>
          <dd>
            <PathList paths={files.remove[group]} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function PathList({ paths }: { paths: string[] }) {
  return (
    <ul className="font-mono text-[11px] leading-[1.45] break-all text-muted-foreground">
      {paths.map((path) => (
        <li key={path}>
          <bdi>{path}</bdi>
        </li>
      ))}
    </ul>
  );
}
