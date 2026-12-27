// Settings > Backup and export (spec 39, 56): the File menu's Save a copy and
// CSV export, and what a CoinLeak file exposes.

import { useEffect, useRef } from "react";
import { FileDown, FileSpreadsheet, Info, type LucideIcon } from "lucide-react";
import { s } from "@/strings";
import { useShot } from "@/lib/shot";
import { Card, Label } from "@/components/common/card";
import { savedCopyToast } from "@/components/common/saved-file-toast";
import { exportCsv, saveCopy } from "@/components/files/file-actions";
import { useFileState } from "@/components/files/use-file";
import { Button } from "@/components/ui/button";

const b = s.backup;

export function BackupSection() {
  const file = useFileState().data?.open;
  const ref = useRef<HTMLDivElement>(null);
  const shot = useShot();
  const loaded = file !== undefined;

  // Demo screenshot aids: `?shot=backup` scrolls here; `backup-done` fakes a
  // saved copy, never opening a file dialog.
  useEffect(() => {
    if (!loaded || (shot !== "backup" && shot !== "backup-done")) return;
    const id = setTimeout(() => {
      ref.current?.scrollIntoView({ block: "center" });
      if (shot === "backup-done") savedCopyToast(s.file.copySaved(4213), "Home money copy.coinleak", () => undefined, Infinity);
    }, 400);
    return () => clearTimeout(id);
  }, [shot, loaded]);

  if (!file) return null;

  return (
    <div ref={ref}>
      <Card className="p-7">
        <Label>{b.title}</Label>
        <p className="mt-2 text-sm text-muted-foreground">{b.hint}</p>
        <div className="mt-5 divide-y divide-border rounded-2xl border border-border">
          <Row icon={FileDown} title={b.copyTitle} body={b.copyBody(file.demo ? s.file.demoCopy : file.name)}>
            <Button size="sm" onClick={() => void saveCopy()}>
              {s.file.saveCopy}
            </Button>
          </Row>
          <Row icon={FileSpreadsheet} title={b.csvTitle} body={b.csvBody}>
            <Button variant="outline" size="sm" onClick={() => void exportCsv()}>
              {b.csvButton}
            </Button>
          </Row>
        </div>
        <div className="mt-5 flex gap-3 rounded-2xl bg-primary/[0.06] p-4">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" strokeWidth={1.75} />
          <div>
            <div className="text-sm font-medium">{b.plainTitle}</div>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{s.file.safety}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Row(props: { icon: LucideIcon; title: string; body: string; children: React.ReactNode }) {
  const Icon = props.icon;
  return (
    <div className="flex items-center justify-between gap-6 px-4 py-3.5">
      <div className="flex min-w-0 gap-3">
        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        <div className="min-w-0">
          <div className="text-sm font-medium">{props.title}</div>
          <p className="mt-0.5 text-sm text-muted-foreground">{props.body}</p>
        </div>
      </div>
      <div className="shrink-0">{props.children}</div>
    </div>
  );
}
