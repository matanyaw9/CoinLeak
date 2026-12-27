// The list on Transactions: day headers and rows, of which only those near the
// screen are drawn (lib/windowed.ts); the rest is empty space of their height.
// Selecting, sorting and the arrow keys work on all the rows, drawn or not.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TransactionRow } from "@shared/types";
import type { DayGroup } from "@/lib/day-groups";
import { linesIn, offsetsOf, piecesOf, type Drawn } from "@/lib/windowed";

type Line = { key: string; group: DayGroup; row: TransactionRow | null };

/** What a line is until it is drawn and measured. A row with a question under it is taller. */
const HEADER_HEIGHT = 41;
const ROW_HEIGHT = 65;
/** Lines drawn above and below the screen, about 900 pixels. */
const SPARE = 14;

export function RowList({
  groups,
  withHeaders,
  held,
  renderHeader,
  renderRow,
}: {
  groups: DayGroup[];
  withHeaders: boolean;
  /** Rows that stay drawn when scrolled away: the one with keyboard focus, or an open note. */
  held: (number | null | undefined)[];
  renderHeader: (group: DayGroup) => ReactNode;
  renderRow: (row: TransactionRow) => ReactNode;
}) {
  const lines = useMemo<Line[]>(
    () =>
      groups.flatMap((group) => [
        ...(withHeaders ? [{ key: `day-${group.date}`, group, row: null }] : []),
        ...group.rows.map((row) => ({ key: `row-${row.id}`, group, row })),
      ]),
    [groups, withHeaders],
  );
  const [measured, setMeasured] = useState<ReadonlyMap<string, number>>(new Map());
  const offsets = useMemo(
    () => offsetsOf(lines.map((l) => measured.get(l.key) ?? (l.row ? ROW_HEIGHT : HEADER_HEIGHT))),
    [lines, measured],
  );
  const [drawn, setDrawn] = useState<Drawn>({ first: 0, last: 32 });
  const box = useRef<HTMLDivElement>(null);

  const look = useCallback(() => {
    if (!box.current) return;
    const top = -box.current.getBoundingClientRect().top;
    const next = linesIn(offsets, top, top + window.innerHeight, SPARE);
    setDrawn((now) => (now.first === next.first && now.last === next.last ? now : next));
  }, [offsets]);

  // Before the screen is painted, so a new sort or filter never shows a gap.
  useLayoutEffect(look, [look]);
  useEffect(() => {
    // Scrolling happens in an element above; `capture` hears it from there.
    window.addEventListener("scroll", look, { capture: true, passive: true });
    window.addEventListener("resize", look);
    return () => {
      window.removeEventListener("scroll", look, { capture: true });
      window.removeEventListener("resize", look);
    };
  }, [look]);

  // A drawn line's real height replaces the guess, also when it changes later (a question answered, a narrower window).
  const [observer] = useState(() =>
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver((entries) => {
          const sizes = entries
            .map((e) => [(e.target as HTMLElement).dataset["line"] ?? "", e.target.getBoundingClientRect().height] as const)
            .filter(([, height]) => height > 0);
          setMeasured((now) => (sizes.every(([key, height]) => now.get(key) === height) ? now : new Map([...now, ...sizes])));
        }),
  );
  const measure = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return;
      observer?.observe(el);
      return () => observer?.unobserve(el);
    },
    [observer],
  );

  const heldKeys = new Set(held.map((id) => `row-${id}`));
  const heldLines = lines.flatMap((l, i) => (heldKeys.has(l.key) ? [i] : []));

  return (
    <div ref={box}>
      {piecesOf(offsets, drawn, heldLines).map((piece) => {
        if (!("line" in piece)) return <div key={`space-${piece.from}`} aria-hidden style={{ height: piece.height }} />;
        const line = lines[piece.line];
        if (!line) return null;
        return (
          <div key={line.key} ref={measure} data-line={line.key}>
            {line.row ? renderRow(line.row) : renderHeader(line.group)}
          </div>
        );
      })}
    </div>
  );
}
