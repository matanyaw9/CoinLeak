// Start new, after the file was chosen (spec 56): empty, from another file
// keeping what is ticked (F99), or demo data (F98). Main writes the file.

import { useRef, useState } from "react";
import { FilePlus2, Files, FlaskConical, LockKeyhole, type LucideIcon } from "lucide-react";
import type { RestoreKeep } from "@shared/types";
import { s } from "@/strings";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { useRoving } from "@/lib/roving";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/misc";

const n = s.file.newFile;
const c = s.restoreChoice;
const WAYS = ["empty", "file", "demo"] as const;
type Way = (typeof WAYS)[number];
const ICONS: Record<Way, LucideIcon> = { empty: FilePlus2, file: Files, demo: FlaskConical };
const PARTS = ["transactions", "categories", "rules"] as const;

export function NewFileDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const { list, item } = useRoving(WAYS);
  const choices = useRef<HTMLUListElement | null>(null);

  /** Main opens the file and reloads the window; a cancelled source dialog leaves this one open. */
  const create = (args: { from: "empty" | "demo" } | { from: "file"; keep: RestoreKeep }) => {
    setBusy(true);
    call("file:startNew", args)
      .then((done) => done && onClose())
      .catch((e: unknown) => showFailure(e, s.file.failed.startNew))
      .finally(() => setBusy(false));
  };

  const pick = (way: Way) => {
    if (way === "file") setChoosing(true);
    else create({ from: way });
  };

  if (choosing) {
    return (
      <KeepDialog
        onClose={() => setChoosing(false)}
        onContinue={(keep) => {
          setChoosing(false);
          create({ from: "file", keep });
        }}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* Focus starts on the first way, so the arrow keys work at once. */}
      <DialogContent className="max-w-md p-7" initialFocus={() => choices.current?.querySelector("button") ?? true}>
        <DialogTitle>{n.title(name)}</DialogTitle>
        <ul
          ref={(el) => {
            choices.current = el;
            list(el);
          }}
          className="mt-5 space-y-2"
        >
          {WAYS.map((way, i) => {
            const Icon = ICONS[way];
            return (
              <li key={way}>
                <button
                  type="button"
                  {...item(i)}
                  disabled={busy}
                  onClick={() => pick(way)}
                  className="flex w-full items-start gap-3 rounded-2xl border border-border px-3.5 py-3 text-start outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 disabled:hover:bg-transparent"
                >
                  <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{n.ways[way].label}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{n.ways[way].hint}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <DialogDescription className="mt-4 text-xs leading-relaxed">{s.file.safety}</DialogDescription>
        <div className="mt-5 flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            {s.file.cancel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * "What to bring over" (spec 41 B, 46 A), before the file picker. Everything
 * starts ticked. Rules need categories, so while Rules is ticked, Categories
 * stays ticked. Space or Enter on a tick box ticks it (the dialog rule),
 * Enter on Continue continues, Esc goes back.
 */
function KeepDialog(props: { onClose: () => void; onContinue: (keep: RestoreKeep) => void }) {
  const [keep, setKeep] = useState<RestoreKeep>({ transactions: true, categories: true, rules: true });
  const isLocked = (part: keyof RestoreKeep) => part === "categories" && keep.rules;
  const tick = (part: keyof RestoreKeep) => {
    if (isLocked(part)) return;
    const next = { ...keep, [part]: !keep[part] };
    if (next.rules) next.categories = true;
    setKeep(next);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="max-w-md p-7">
        <DialogTitle>{c.title}</DialogTitle>
        <div className="mt-4 flex flex-col gap-1">
          {PARTS.map((part) => (
            <label key={part} className="flex items-start gap-3 py-1.5 text-sm">
              <Checkbox
                className={cn("mt-0.5", isLocked(part) && "cursor-default opacity-50")}
                checked={keep[part]}
                onClick={() => tick(part)}
                // A locked box stays on the Tab path, and its name says why it does not untick.
                aria-label={isLocked(part) ? `${c.parts[part].label}. ${c.locked}` : c.parts[part].label}
              />
              <span className="flex flex-col">
                <span>{c.parts[part].label}</span>
                <span className="text-xs text-muted-foreground">{c.parts[part].hint}</span>
                {isLocked(part) && (
                  <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                    <LockKeyhole className="size-3 shrink-0" strokeWidth={1.75} />
                    {c.locked}
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
        <DialogDescription className="mt-3 leading-relaxed">{c.without}</DialogDescription>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={props.onClose}>
            {c.cancel}
          </Button>
          <Button disabled={!PARTS.some((part) => keep[part])} onClick={() => props.onContinue(keep)}>
            {c.next}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
