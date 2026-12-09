// What every Home chart shares for "Jump to transactions" (spec 48 A): a hover
// tooltip that stays open while the pointer moves into it, the button inside
// it, and the right-click menu on a mark. A click never opens Transactions.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ContextMenu } from "@base-ui/react/context-menu";
import { Menu } from "@base-ui/react/menu";
import { ArrowUpRight } from "lucide-react";
import { s } from "@/strings";
import { ChartTooltip, type TooltipRow } from "@/components/charts/chart-tooltip";

/** How long the tooltip waits after the pointer leaves a mark, so it can reach the tooltip. */
const GRACE_MS = 350;
const GAP = 10;

export interface Tip<T> {
  value: T;
  x: number;
  y: number;
  /** Open to the left of the point (the point is in the right half). */
  flip: boolean;
}

/** Equal values: the same thing, or plain objects with the same fields (`{ i, key }`). */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Put `box` as the ref of the element (position: relative) the tooltip is drawn in. */
export function useTip<T>() {
  const boxEl = useRef<HTMLElement | null>(null);
  const box = (node: HTMLElement | null) => {
    boxEl.current = node;
  };
  const [tip, setTip] = useState<Tip<T> | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const keep = () => window.clearTimeout(timer.current);
  useEffect(() => keep, []);

  const showAt = (value: T, x: number, y: number, flip: boolean) => {
    keep();
    // The same tooltip in the same place keeps the old state, so the chart is not drawn again
    // on every mouse move (owner, 2026-12-09: "It lags a bit, in the Home tab").
    setTip((old) =>
      old && sameValue(old.value, value) && old.x === x && old.y === y && old.flip === flip ? old : { value, x, y, flip },
    );
  };
  const show = (value: T, e: { clientX: number; clientY: number }) => {
    const r = boxEl.current?.getBoundingClientRect();
    if (!r) return;
    const x = e.clientX - r.left;
    showAt(value, x, e.clientY - r.top, x > r.width / 2);
  };
  /** The pointer left a mark: close after a pause, unless it reaches the tooltip. */
  const leave = () => {
    keep();
    timer.current = window.setTimeout(() => setTip(null), GRACE_MS);
  };
  const close = () => {
    keep();
    setTip(null);
  };
  /** The box's width, for keys that place the tooltip without a pointer. */
  const width = () => boxEl.current?.getBoundingClientRect().width ?? 0;
  const scrollTo = () => boxEl.current?.scrollIntoView({ block: "center" });
  return { box, tip, show, showAt, leave, keep, close, width, scrollTo };
}

/** The tooltip, placed beside the point and kept inside the window. Hovering it holds it open. */
export function TipPopup<T>({ tip, onEnter, onLeave, children }: { tip: Tip<T>; onEnter: () => void; onLeave: () => void; children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  // A narrow card cannot hold the tooltip beside the point: slide it back into the window.
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    const r = el.current?.getBoundingClientRect();
    if (!r) return;
    const edge = 12;
    const left = r.left - shift;
    const right = r.right - shift;
    setShift(right > window.innerWidth - edge ? window.innerWidth - edge - right : left < edge ? edge - left : 0);
  }, [tip.x, tip.y, tip.flip, shift]);
  return (
    <div
      ref={el}
      className="absolute z-10"
      style={{ left: tip.x + shift, top: tip.y + 4, transform: tip.flip ? `translateX(calc(-100% - ${GAP}px))` : `translateX(${GAP}px)` }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      // A press on the button keeps focus where it is, so a focused name does not close the tooltip first.
      onMouseDown={(e) => e.preventDefault()}
    >
      {children}
    </div>
  );
}

/** A chart tooltip with the Jump button as its last line. */
export function JumpTooltip({
  title,
  rows,
  note,
  onJump,
}: {
  title: ReactNode;
  rows: TooltipRow[];
  /** The line above the button: what a click does here. */
  note?: ReactNode;
  /** Absent when there is nothing to jump to (the hub of the flow, say). */
  onJump?: () => void;
}) {
  return (
    <ChartTooltip
      title={title}
      rows={rows}
      hint={
        <>
          {note && <div className="mb-1.5">{note}</div>}
          {onJump && (
            <button
              type="button"
              tabIndex={-1}
              onClick={onJump}
              className="flex w-full items-center gap-1.5 rounded-lg bg-accent/60 px-2 py-1 text-xs font-medium text-foreground transition-colors outline-none hover:bg-accent"
            >
              <ArrowUpRight className="size-3.5" />
              {s.chartJump.button}
              <kbd className="ms-auto rounded border border-border px-1 text-[10px] text-muted-foreground">J</kbd>
            </button>
          )}
        </>
      }
    />
  );
}

export interface JumpTarget {
  /** Names the mark in the menu. */
  name: string;
  onJump: () => void;
}

const POPUP =
  "z-50 min-w-52 origin-(--transform-origin) rounded-2xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg shadow-black/10 outline-none data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 transition-[opacity,scale] duration-150 dark:shadow-black/40";
const ITEM = "flex cursor-pointer data-[disabled]:cursor-default items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none select-none data-[highlighted]:bg-accent";

/**
 * A right click on a mark offers "Jump to transactions". `target` says which
 * mark the pointer is on; with none, no menu opens.
 */
export function ChartMenu({ target, children }: { target: () => JumpTarget | null; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // Held while open: the pointer leaves the mark when the menu appears.
  const [held, setHeld] = useState<JumpTarget | null>(null);
  return (
    <ContextMenu.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) return setOpen(false);
        const now = target();
        if (!now) return;
        setHeld(now);
        setOpen(true);
      }}
    >
      <ContextMenu.Trigger render={<div />}>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="isolate z-50">
          <ContextMenu.Popup className={POPUP}>
            {held && (
              <>
                <div className="truncate px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{held.name}</div>
                <Menu.Item className={ITEM} onClick={held.onJump}>
                  <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                  {s.chartJump.button}
                </Menu.Item>
              </>
            )}
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
