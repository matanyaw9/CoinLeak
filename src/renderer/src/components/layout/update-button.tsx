// The sidebar's Update button (spec 51, F108) and the hook that follows the
// update state from main. Only shows when a version is found, being downloaded
// or ready; the click is what starts each step. Nothing happens by itself.

import { useEffect, useState } from "react";
import { CircleArrowDown, RefreshCw } from "lucide-react";
import type { UpdateState } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { call, listen } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { hashParam } from "@/lib/shot";
import { KeyHint } from "@/components/common/key-hint";
import { keyFor } from "@/lib/shortcuts";

/** The words on the button, or null when it is not shown. */
export function updateLabel(state: UpdateState): string | null {
  switch (state.kind) {
    case "available":
      return s.update.available(state.version);
    case "downloading":
      return s.update.downloading(state.percent);
    case "ready":
      return s.update.restart;
    default:
      return null;
  }
}

/** The one line About shows after "Check for updates", or null before any answer. */
export function checkResultText(state: UpdateState): string | null {
  switch (state.kind) {
    case "upToDate":
      return s.about.upToDate;
    case "available":
    case "ready":
      return s.about.newVersion(state.version);
    case "downloading":
      return s.update.downloading(state.percent);
    case "checking":
      return s.about.checking;
    case "failed":
      return s.about.checkFailed;
    default:
      return null;
  }
}

/** Screenshot aid (dev start route only): `?shot=update-available` or `update-ready` fakes the state. */
function fakedState(): UpdateState | null {
  const shot = hashParam("shot");
  if (shot === "update-available") return { kind: "available", version: "0.1.3" };
  if (shot === "update-ready") return { kind: "ready", version: "0.1.3" };
  return null;
}

/** The current update state: asked once, then pushed by main on every change. */
export function useUpdateState(): UpdateState {
  const [state, setState] = useState<UpdateState>(() => fakedState() ?? { kind: "idle" });
  useEffect(() => {
    if (fakedState()) return;
    let live = true;
    call("updates:get", undefined)
      .then((now) => live && setState(now))
      .catch(() => undefined);
    const stop = listen("updates:state", setState);
    return () => {
      live = false;
      stop();
    };
  }, []);
  return state;
}

/** One click, one step: download when available, restart when ready. */
async function step(state: UpdateState): Promise<void> {
  try {
    if (state.kind === "available") await call("updates:download", undefined);
    else if (state.kind === "ready") await call("updates:install", undefined);
  } catch (e) {
    showFailure(e, s.update.failed);
  }
}

export function UpdateButton() {
  const state = useUpdateState();
  const label = updateLabel(state);
  if (label === null) return null;
  const busy = state.kind === "downloading";
  const Icon = state.kind === "ready" ? RefreshCw : CircleArrowDown;
  return (
    <button
      type="button"
      data-update-button=""
      aria-disabled={busy || undefined}
      onClick={() => {
        if (!busy) void step(state);
      }}
      className={cn(
        "mb-3 flex w-full items-center gap-2 rounded-lg bg-primary px-2.5 py-2 text-[13px] font-medium text-primary-foreground transition-colors outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-sidebar-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar",
        busy && "opacity-60 hover:bg-primary",
      )}
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.75} />
      <span className="flex-1 truncate text-start">{label}</span>
      <KeyHint keys={keyFor("update", false)} className="border-primary-foreground/40 text-primary-foreground/80" />
    </button>
  );
}

/** The U key presses the sidebar button, whichever of its three states it is in. */
export function pressUpdateButton(): void {
  document.querySelector<HTMLButtonElement>("[data-update-button]")?.click();
}
