// Settings > Profiles (spec 19): the list, Add (empty, from a backup, or the
// Demo: spec 46 B), rename in place, Delete (type the name to confirm), and
// the Demo profile's Reset.

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArchiveRestore, FilePlus2, FlaskConical, Plus, type LucideIcon } from "lucide-react";
import type { Profile } from "@shared/types";
import { s } from "@/strings";
import { showFailure } from "@/lib/failure";
import { ApiError, call } from "@/lib/api";
import { useRoving } from "@/lib/roving";
import { useShot } from "@/lib/shot";
import { Card, Label } from "@/components/common/card";
import { RestoreDialog, restoreBackup } from "@/components/settings/backup-section";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/misc";
import { switchProfile } from "./profile-switcher";
import { useProfiles } from "./use-profiles";

/** Which window is open: the three ways to add, the name for an empty profile, the restore choices, or Delete. */
type Open = { kind: "add" } | { kind: "name" } | { kind: "restore" } | { kind: "delete"; id: string } | null;

const p = s.profiles;

function showError(e: unknown): void {
  showFailure(e, s.errors.failed.profiles);
}

export function ProfilesSection() {
  const list = useProfiles().data;
  const client = useQueryClient();
  // Screenshot aids: `?shot=profiles-add` opens the Add dialog, `profiles-rename` the open profile's name box.
  const shot = useShot();
  const [open, setOpen] = useState<Open>(shot === "profiles-add" ? { kind: "add" } : null);
  const [busy, setBusy] = useState(false);
  // The three add windows swap one for another, so each cannot remember where
  // focus came from: once the last one closes, it goes back to the Add button.
  const addButton = useRef<HTMLButtonElement>(null);
  const adding = useRef(false);
  useEffect(() => {
    if (open && open.kind !== "delete") adding.current = true;
    else if (!open && adding.current) {
      adding.current = false;
      addButton.current?.focus();
    }
  }, [open]);
  if (!list) return null;

  const hasDemo = list.profiles.some((x) => x.demo);
  const toDelete = open?.kind === "delete" ? list.profiles.find((x) => x.id === open.id) : undefined;

  /** Runs a change, refreshes the list, and closes the dialog. */
  const change = (action: () => Promise<unknown>, done?: () => void) => {
    setBusy(true);
    action()
      .then(() => {
        setOpen(null);
        done?.();
        return client.invalidateQueries({ queryKey: ["profiles:list"] });
      })
      .catch(showError)
      .finally(() => setBusy(false));
  };

  const pick = (way: Way) => {
    if (way === "empty") setOpen({ kind: "name" });
    if (way === "restore") setOpen({ kind: "restore" });
    if (way === "demo") change(() => call("profiles:addDemo", undefined));
  };

  return (
    <Card className="p-7">
      <Label>{p.title}</Label>
      <p className="mt-2 text-sm text-muted-foreground">{p.hint}</p>
      <ul className="mt-5 divide-y divide-border rounded-2xl border border-border">
        {list.profiles.map((profile) => (
          <ProfileRow
            key={profile.id}
            profile={profile}
            profiles={list.profiles}
            isCurrent={profile.id === list.current}
            busy={busy}
            startRenaming={shot === "profiles-rename" && profile.id === list.current}
            onReset={() => change(() => call("profiles:resetDemo", undefined), () => toast.success(p.resetDone))}
            onDelete={() => setOpen({ kind: "delete", id: profile.id })}
          />
        ))}
      </ul>
      <div className="mt-4">
        <Button ref={addButton} variant="outline" size="sm" disabled={busy} focusableWhenDisabled onClick={() => setOpen({ kind: "add" })}>
          <Plus className="size-3.5" />
          {p.add}
        </Button>
      </div>

      {open?.kind === "add" && <AddDialog hasDemo={hasDemo} busy={busy} onClose={() => setOpen(null)} onPick={pick} />}
      {open?.kind === "name" && (
        <NameDialog busy={busy} onClose={() => setOpen(null)} onSave={(name) => change(() => call("profiles:add", { name }))} />
      )}
      {open?.kind === "restore" && (
        <RestoreDialog
          onClose={() => setOpen(null)}
          onContinue={(keep) => {
            setOpen(null);
            setBusy(true);
            void restoreBackup(keep).finally(() => setBusy(false));
          }}
        />
      )}
      {toDelete && (
        <DeleteDialog
          profile={toDelete}
          after={afterDelete(list.profiles, list.current, toDelete)}
          busy={busy}
          onClose={() => setOpen(null)}
          onDelete={() => change(() => call("profiles:delete", { id: toDelete.id }))}
        />
      )}
    </Card>
  );
}

function ProfileRow(props: {
  profile: Profile;
  profiles: Profile[];
  isCurrent: boolean;
  busy: boolean;
  startRenaming: boolean;
  onReset: () => void;
  onDelete: () => void;
}) {
  const { profile, isCurrent } = props;
  const [renaming, setRenaming] = useState(props.startRenaming);
  const renameButton = useRef<HTMLButtonElement>(null);

  return (
    <li className="px-4 py-3">
      <div className="flex items-center gap-3">
        {profile.demo && <FlaskConical className="size-4 shrink-0 text-status-heads-up" strokeWidth={1.75} />}
        {renaming ? (
          <NameBox
            profile={profile}
            profiles={props.profiles}
            onDone={(hadFocus) => {
              // From the keyboard, focus goes back to this line's Rename button.
              if (hadFocus) renameButton.current?.focus();
              setRenaming(false);
            }}
          />
        ) : (
          <span className="min-w-0 truncate text-sm font-medium" title={p.renameHint} onDoubleClick={() => setRenaming(true)}>
            {profile.name}
          </span>
        )}
        {isCurrent && <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{p.current}</span>}
        <div className="ms-auto flex shrink-0 items-center gap-1">
          {profile.demo && (
            <Button variant="ghost" size="sm" disabled={props.busy} onClick={props.onReset}>
              {p.resetDemo}
            </Button>
          )}
          <Button ref={renameButton} variant="ghost" size="sm" onClick={() => setRenaming(true)}>
            {p.rename}
          </Button>
          <Button variant="ghost" size="sm" className="text-destructive" onClick={props.onDelete}>
            {p.delete}
          </Button>
          {!isCurrent && (
            <Button variant="outline" size="sm" onClick={() => switchProfile(profile.id)}>
              {p.open}
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

/** Why a new name for profile `id` is refused, or null. Case and outer spaces do not make a name different. */
export function nameProblem(name: string, profiles: Profile[], id: string): "empty" | "taken" | null {
  const clean = name.trim().toLowerCase();
  if (clean === "") return "empty";
  return profiles.some((x) => x.id !== id && x.name.toLowerCase() === clean) ? "taken" : null;
}

/**
 * The name as a text box (F96). Enter saves, Esc cancels, leaving the box
 * saves. A refused name keeps the box open with the reason under it.
 * `onDone` hears whether the box still had focus.
 */
function NameBox(props: { profile: Profile; profiles: Profile[]; onDone: (hadFocus: boolean) => void }) {
  const { profile } = props;
  const client = useQueryClient();
  const [name, setName] = useState(profile.name);
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  // Set on the way out, so the blur of a closing box does not save.
  const closed = useRef(false);

  useEffect(() => {
    box.current?.focus();
    box.current?.select();
  }, []);

  const close = () => {
    const hadFocus = document.activeElement === box.current;
    closed.current = true;
    props.onDone(hadFocus);
  };

  const save = async () => {
    if (saving.current || closed.current) return;
    const clean = name.trim();
    if (clean === profile.name) return close();
    const refused = nameProblem(clean, props.profiles, profile.id);
    if (refused) return setProblem(p.nameProblem[refused]);
    saving.current = true;
    try {
      await call("profiles:rename", { id: profile.id, name: clean });
      await client.invalidateQueries({ queryKey: ["profiles:list"] });
      close();
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : s.errors.failed.profiles);
    } finally {
      saving.current = false;
    }
  };

  return (
    <div className="w-64 min-w-0">
      <Input
        ref={box}
        className="h-8"
        maxLength={40}
        aria-label={p.name}
        aria-invalid={problem !== null}
        aria-describedby={problem ? `rename-problem-${profile.id}` : undefined}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setProblem(null);
        }}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Enter") void save();
          else if (!saving.current) close();
        }}
      />
      {problem && (
        <p id={`rename-problem-${profile.id}`} role="alert" className="mt-1 text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

const WAYS = ["empty", "restore", "demo"] as const;
type Way = (typeof WAYS)[number];
const WAY_ICONS: Record<Way, LucideIcon> = { empty: FilePlus2, restore: ArchiveRestore, demo: FlaskConical };

/** "Add a profile" (F98): three ways in one list. Up and Down move, Enter picks. */
function AddDialog(props: { hasDemo: boolean; busy: boolean; onClose: () => void; onPick: (way: Way) => void }) {
  // There is only ever one Demo profile.
  const taken = (way: Way | undefined) => way === "demo" && props.hasDemo;
  const { list, item } = useRoving(WAYS, { skip: (i) => taken(WAYS[i]) });
  const choices = useRef<HTMLDivElement>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      {/* Focus starts on the first way, so the arrow keys work at once. Closing hands focus nowhere: the next
          window would lose it. The section puts it back on the Add button. */}
      <DialogContent className="max-w-md p-7" initialFocus={() => choices.current?.querySelector("button") ?? true} finalFocus={false}>
        <DialogTitle>{p.add}</DialogTitle>
        <div ref={choices} className="mt-5">
          <ul ref={list} className="space-y-2">
            {WAYS.map((way, i) => {
              const Icon = WAY_ICONS[way];
              return (
                <li key={way}>
                  <button
                    type="button"
                    {...item(i)}
                    disabled={taken(way) || props.busy}
                    onClick={() => props.onPick(way)}
                    className="flex w-full items-start gap-3 rounded-2xl border border-border px-3.5 py-3 text-start outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 disabled:hover:bg-transparent"
                  >
                    <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{p.ways[way].label}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                        {taken(way) ? p.demoTaken : p.ways[way].hint}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="mt-6 flex justify-end">
          <Button variant="ghost" onClick={props.onClose}>
            {p.cancel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NameDialog(props: { busy: boolean; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState("");
  const ok = name.trim().length > 0 && name.trim().length <= 40;
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-w-md p-7">
        <DialogTitle>{p.addTitle}</DialogTitle>
        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (ok) props.onSave(name);
          }}
        >
          <label className="text-sm font-medium" htmlFor="profile-name">
            {p.name}
          </label>
          <Input id="profile-name" autoFocus className="mt-2" maxLength={40} placeholder={p.namePlaceholder} value={name} onChange={(e) => setName(e.target.value)} />
          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={props.onClose}>
              {p.cancel}
            </Button>
            <Button type="submit" disabled={!ok || props.busy}>
              {p.create}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The extra sentence for the delete dialog, mirroring `deleteProfile` in main:
 * the last real profile is replaced by a fresh "Me", and deleting the open
 * one switches to the first real profile left.
 */
function afterDelete(profiles: Profile[], current: string, target: Profile): string | null {
  const realLeft = profiles.filter((x) => !x.demo && x.id !== target.id);
  if (realLeft.length === 0) return p.deleteFresh;
  if (target.id === current) return p.deleteSwitch((realLeft[0] as Profile).name);
  return null;
}

function DeleteDialog(props: { profile: Profile; after: string | null; busy: boolean; onClose: () => void; onDelete: () => void }) {
  const { profile, after, busy, onClose, onDelete } = props;
  const [typed, setTyped] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md p-7">
        <DialogTitle>{p.deleteTitle(profile.name)}</DialogTitle>
        <DialogDescription className="mt-2 leading-relaxed">
          {p.deleteBody}
          {after && ` ${after}`}
        </DialogDescription>
        <label className="mt-5 block text-sm" htmlFor="profile-delete">
          {p.deleteType(profile.name)}
        </label>
        <Input id="profile-delete" autoFocus className="mt-2" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {p.cancel}
          </Button>
          <Button variant="destructive" disabled={typed !== profile.name || busy} onClick={onDelete}>
            {p.delete}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
