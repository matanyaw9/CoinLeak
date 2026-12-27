// Settings > About CoinLeak (spec 42 A, spec 51): the version, the update
// switch and check, two buttons that open fixed GitHub pages in the browser
// (F27, F28), the licence and the credits.

import { useEffect, useRef, useState } from "react";
import { Bug, ClipboardList, Copy, Download, Sparkles, Star, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import type { AppLink, UpdateState } from "@shared/types";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { useAppInfo } from "@/lib/hooks";
import { useShot } from "@/lib/shot";
import { isMac } from "@/lib/shortcuts";
import { Card, Label } from "@/components/common/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { checkResultText, useUpdateState } from "@/components/layout/update-button";
import { WhatsNewDialog } from "@/components/whats-new/whats-new";
import { ReportDialog } from "./report-dialog";

const a = s.about;

const LINKS: { link: AppLink; icon: LucideIcon; text: string; hint?: string }[] = [
  { link: "feedback", icon: Bug, text: a.feedback, hint: a.feedbackHint },
  { link: "star", icon: Star, text: a.star },
];

/** Main holds the addresses; the window only names which page to open. */
async function openLink(link: AppLink): Promise<void> {
  try {
    await call("app:openLink", { link });
  } catch (e) {
    showFailure(e, a.failed);
  }
}

export function AboutSection() {
  const info = useAppInfo();
  const ref = useRef<HTMLDivElement>(null);
  const shot = useShot();
  const [reporting, setReporting] = useState(shot === "report");
  const [newsOpen, setNewsOpen] = useState(false);
  const update = useUpdateState();
  const [autoCheck, setAutoCheck] = useState(true);
  // What the last press of "Check for updates" found; null until pressed.
  const [asked, setAsked] = useState<UpdateState | null>(null);

  useEffect(() => {
    call("updates:autoCheck", undefined)
      .then(setAutoCheck)
      .catch(() => undefined);
  }, []);

  // Demo screenshot aid: `?shot=about` scrolls here, once the cards above have loaded.
  useEffect(() => {
    if (shot !== "about" && shot !== "report") return;
    const id = setTimeout(() => ref.current?.scrollIntoView({ block: "end" }), 800);
    return () => clearTimeout(id);
  }, [shot]);

  const changeAutoCheck = (on: boolean) => {
    setAutoCheck(on);
    call("updates:setAutoCheck", { on }).catch((e: unknown) => {
      setAutoCheck(!on);
      showFailure(e, a.failed);
    });
  };

  const check = async () => {
    // Not supported here (dev run, not Windows): keep the old way, the Releases page.
    if (update.kind === "unsupported") return void openLink("releases");
    setAsked({ kind: "checking" });
    try {
      setAsked(await call("updates:check", undefined));
    } catch {
      setAsked({ kind: "failed" });
    }
  };

  // Once asked, follow the live state (downloading, ready) rather than the old answer.
  const shown = asked !== null && asked.kind !== "checking" && update.kind !== "idle" && update.kind !== "unsupported" ? update : asked;
  const line = shown === null ? null : checkResultText(shown);

  return (
    <div ref={ref}>
      <AboutCard
        version={info.data?.version ?? ""}
        testBuild={info.data && !info.data.release ? { commit: info.data.build?.commit ?? null } : undefined}
        macBuild={isMac() && info.data?.release === true}
        onReport={() => setReporting(true)}
        onWhatsNew={() => setNewsOpen(true)}
        updates={{
          supported: update.kind !== "unsupported",
          busy: asked?.kind === "checking" || update.kind === "checking" || update.kind === "downloading" || update.kind === "ready",
          autoCheck,
          line,
          onAutoCheck: changeAutoCheck,
          onCheck: () => void check(),
        }}
      />
      {reporting && <ReportDialog onClose={() => setReporting(false)} />}
      {newsOpen && <WhatsNewDialog onClose={() => setNewsOpen(false)} />}
    </div>
  );
}

export interface UpdateControls {
  supported: boolean;
  /** A check, a download or a waiting restart: the Check button waits. */
  busy: boolean;
  autoCheck: boolean;
  /** The one line under the button, or null. */
  line: string | null;
  onAutoCheck: (on: boolean) => void;
  onCheck: () => void;
}

const NO_UPDATES: UpdateControls = { supported: false, busy: false, autoCheck: true, line: null, onAutoCheck: () => undefined, onCheck: () => undefined };

/**
 * No hooks, so its test can press the buttons without a browser. `testBuild`: not a release, so it is updated with git,
 * never from GitHub (owner, 2026-12-13). `macBuild`: a release built on this Mac, updated by the install command (spec 60).
 */
export function AboutCard({
  version,
  onReport,
  onWhatsNew,
  updates = NO_UPDATES,
  testBuild,
  macBuild = false,
}: {
  version: string;
  onReport: () => void;
  onWhatsNew: () => void;
  updates?: UpdateControls;
  testBuild?: { commit: string | null };
  macBuild?: boolean;
}) {
  return (
    <Card className="p-7">
      <Label>{a.title}</Label>
      <p className="mt-2 text-sm font-medium">{a.version(version)}</p>
      <Button variant="outline" size="sm" className="mt-3" onClick={onWhatsNew}>
        <Sparkles />
        {s.whatsNew.open}
      </Button>
      {testBuild ? (
        <p className="mt-5 text-sm text-muted-foreground">{a.testBuild(testBuild.commit)}</p>
      ) : macBuild ? (
        macRows()
      ) : (
        updateRows(updates)
      )}
      <div className="mt-5 space-y-4">
        {LINKS.map(({ link, icon: Icon, text, hint }) => (
          <div key={link}>
            <Button variant="outline" size="sm" onClick={() => void openLink(link)}>
              <Icon />
              {text}
            </Button>
            {hint && <p className="mt-1.5 text-sm text-muted-foreground">{hint}</p>}
          </div>
        ))}
      </div>
      <div className="mt-5">
        <Button variant="outline" size="sm" onClick={onReport}>
          <ClipboardList />
          {a.report}
        </Button>
        <p className="mt-1.5 text-sm text-muted-foreground">{a.reportHint}</p>
      </div>
      <div className="mt-5 border-t border-border pt-4 text-sm leading-relaxed text-muted-foreground">
        <p>{a.license}</p>
        <p>{s.settings.aboutBody}</p>
      </div>
    </Card>
  );
}

const COMMAND_ID = "mac-install-command";

/** Main writes its own copy of the command. Should that fail, the command is selected for Cmd+C (the Edit menu). */
async function copyCommand(): Promise<void> {
  try {
    await call("app:copyInstallCommand", undefined);
    toast.success(a.macCopied);
  } catch {
    const command = document.getElementById(COMMAND_ID);
    if (!command) return;
    window.getSelection()?.selectAllChildren(command);
    toast.info(a.macSelected);
  }
}

/** How a Mac build is updated: the install command, with a Copy button. */
function macRows() {
  return (
    <div className="mt-5">
      <p className="text-sm text-muted-foreground">{a.macBuild}</p>
      <div className="mt-2 space-y-2">
        <code id={COMMAND_ID} className="block rounded-md bg-secondary px-2 py-1.5 font-mono text-xs break-all select-all">
          {a.macCommand}
        </code>
        <Button variant="outline" size="sm" onClick={() => void copyCommand()}>
          <Copy />
          {a.macCopy}
        </Button>
      </div>
    </div>
  );
}

/** Automatic checks, Check for updates and its answer. */
function updateRows(updates: UpdateControls) {
  return (
    <>
      <div className="mt-5">
        <div className="flex items-center gap-3">
          <Switch id="auto-update" checked={updates.autoCheck} onCheckedChange={updates.onAutoCheck} aria-labelledby="auto-update-label" />
          <span id="auto-update-label" className="text-sm">
            {a.autoCheck}
          </span>
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">{a.autoCheckHint}</p>
      </div>
      <div className="mt-5">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" size="sm" disabled={updates.busy} onClick={updates.onCheck}>
            <Download />
            {a.updates}
          </Button>
          <Button variant="link" size="xs" onClick={() => void openLink("releases")}>
            {a.allVersions}
          </Button>
        </div>
        {updates.line !== null && (
          <p role="status" className="mt-1.5 text-sm">
            {updates.line}
          </p>
        )}
        {!updates.supported && <p className="mt-1.5 text-sm text-muted-foreground">{a.updatesHint}</p>}
      </div>
    </>
  );
}
