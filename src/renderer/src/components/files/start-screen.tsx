// The start screen (spec 56): shown when no file is open (first start, the
// file moved, or not synced down yet). Start new, Open, the demo, and the
// recent files.

import { useEffect, useRef } from "react";
import { FilePlus2, FlaskConical, FolderOpen } from "lucide-react";
import type { RecentFile } from "@shared/types";
import { s } from "@/strings";
import { Button } from "@/components/ui/button";
import { Card, Label } from "@/components/common/card";
import { Logo } from "@/components/layout/logo";
import { UpdateButton } from "@/components/layout/update-button";
import { openFile, openRecent, removeRecent, tryDemo, useFileWindows } from "./file-actions";
import { RecentList } from "./recent-list";

const t = s.file.start;

export function StartScreen({ recent }: { recent: RecentFile[] }) {
  const { startNew } = useFileWindows();
  const actions = useRef<HTMLDivElement>(null);
  // The keyboard starts on Start new.
  useEffect(() => {
    actions.current?.querySelector("button")?.focus();
  }, []);

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-8">
      <div className="my-auto w-full max-w-xl">
        <div className="flex flex-col items-center text-center">
          <Logo className="size-14 text-foreground" />
          <h1 className="mt-3 font-heading text-4xl tracking-tight">{t.title}</h1>
          <p className="mt-2 text-muted-foreground">{t.body}</p>
        </div>
        <div ref={actions} className="mt-7 flex justify-center gap-3">
          <Button size="lg" className="h-11 rounded-xl px-5 text-[15px]" onClick={startNew}>
            <FilePlus2 />
            {t.startNew}
          </Button>
          <Button variant="outline" size="lg" className="h-11 rounded-xl px-5 text-[15px]" onClick={openFile}>
            <FolderOpen />
            {t.open}
          </Button>
          <Button variant="outline" size="lg" className="h-11 rounded-xl px-5 text-[15px]" onClick={tryDemo}>
            <FlaskConical />
            {t.demo}
          </Button>
        </div>
        {recent.length > 0 && (
          <Card className="mt-8">
            <Label className="mb-3">{t.recent}</Label>
            <RecentList files={recent} onOpen={openRecent} onRemove={removeRecent} />
          </Card>
        )}
        <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">{t.tip}</p>
        {/* A file from a newer CoinLeak cannot open here: updating must be possible from this screen. */}
        <div className="mx-auto mt-4 max-w-64">
          <UpdateButton />
        </div>
      </div>
    </div>
  );
}
