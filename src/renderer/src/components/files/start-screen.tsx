// The start screen (spec 56): shown when no file is open (first start, the
// file moved, or not synced down yet). Data from before that is not a file
// yet (spec 57), Start new, Open, the demo, and the recent files. With a file
// open it can be shown from the File menu, and Esc goes back.

import { useEffect, useRef } from "react";
import { ArrowLeft, FilePlus2, FlaskConical, FolderOpen } from "lucide-react";
import type { OldProfile, RecentFile } from "@shared/types";
import { s } from "@/strings";
import { Button } from "@/components/ui/button";
import { Card, Label } from "@/components/common/card";
import { Logo } from "@/components/layout/logo";
import { UpdateButton } from "@/components/layout/update-button";
import { openFile, openRecent, removeRecent, tryDemo, useFileWindows } from "./file-actions";
import { OldData } from "./old-data";
import { RecentList } from "./recent-list";

const t = s.file.start;

interface Props {
  recent: RecentFile[];
  oldProfiles: OldProfile[];
  /** Set when a file is open behind this screen: what it is called, and how to return. */
  back?: { name: string; go: () => void };
}

export function StartScreen({ recent, oldProfiles, back }: Props) {
  const { startNew } = useFileWindows();
  const old = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  // The keyboard starts on the data from before, else on Start new.
  useEffect(() => {
    (old.current ?? actions.current)?.querySelector("button")?.focus();
  }, []);
  const hasOld = oldProfiles.length > 0;

  return (
    <div
      className="flex h-full items-center justify-center overflow-y-auto p-8"
      onKeyDown={(e) => e.key === "Escape" && back?.go()}
    >
      <div className="my-auto w-full max-w-xl">
        {back && (
          <Button variant="ghost" size="sm" className="mb-4" onClick={back.go}>
            <ArrowLeft />
            {s.file.old.back(back.name)}
          </Button>
        )}
        <div className="flex flex-col items-center text-center">
          <Logo className="size-14 text-foreground" />
          <h1 className="mt-3 font-heading text-4xl tracking-tight">{t.title}</h1>
          <p className="mt-2 text-muted-foreground">{t.body}</p>
        </div>
        {hasOld && (
          <div ref={old} className="mt-7">
            <OldData profiles={oldProfiles} />
          </div>
        )}
        <div ref={actions} className="mt-7 flex justify-center gap-3">
          {/* Saving the data from before comes first: then Start new is one choice among the three. */}
          <Button variant={hasOld ? "outline" : "default"} size="lg" className="h-11 rounded-xl px-5 text-[15px]" onClick={startNew}>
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
            {/* Back first: opening the file that is open already changes nothing in main. */}
            <RecentList
              files={recent}
              onOpen={(index) => {
                back?.go();
                openRecent(index);
              }}
              onRemove={removeRecent}
            />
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
