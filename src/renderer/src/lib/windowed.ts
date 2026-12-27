// Drawing only the part of a long list that is on screen. A year of rows is
// tens of thousands of page elements, and building them all made opening,
// sorting and sorting into categories slow. Plain functions; the list itself
// is components/transactions/row-list.tsx.

/** The lines to draw, `first` up to but not including `last`. */
export interface Drawn {
  first: number;
  last: number;
}

/** Where each line starts, in pixels from the top of the list; the last entry is the whole height. */
export function offsetsOf(heights: readonly number[]): number[] {
  const offsets = [0];
  for (const height of heights) offsets.push((offsets.at(-1) ?? 0) + height);
  return offsets;
}

/** The line at `y`: the last one that starts at or above it. */
function lineAt(offsets: readonly number[], y: number): number {
  let low = 0;
  let high = offsets.length - 2;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((offsets[middle] ?? 0) <= y) low = middle;
    else high = middle - 1;
  }
  return Math.max(0, low);
}

/** Moves in steps of this many lines, so a small scroll draws nothing new. */
const STEP = 8;

/** The lines from `top` to `bottom`, and `spare` more on each side so a scroll does not show a gap. */
export function linesIn(offsets: readonly number[], top: number, bottom: number, spare: number): Drawn {
  const count = offsets.length - 1;
  if (count <= 0) return { first: 0, last: 0 };
  const first = Math.max(0, lineAt(offsets, top) - spare);
  const last = lineAt(offsets, bottom) + 1 + spare;
  return { first: Math.floor(first / STEP) * STEP, last: Math.min(count, Math.ceil(last / STEP) * STEP) };
}

/** What goes on the page, in order: lines, and empty space as tall as the lines left out. `held` are always drawn. */
export type Piece = { line: number } | { from: number; height: number };

export function piecesOf(offsets: readonly number[], drawn: Drawn, held: readonly number[]): Piece[] {
  const count = offsets.length - 1;
  const lines = new Set(held.filter((i) => i >= 0 && i < count));
  for (let i = Math.max(0, drawn.first); i < Math.min(count, drawn.last); i++) lines.add(i);
  const pieces: Piece[] = [];
  let next = 0;
  const gapTo = (line: number) => {
    if (line > next) pieces.push({ from: next, height: (offsets[line] ?? 0) - (offsets[next] ?? 0) });
  };
  for (const line of [...lines].sort((a, b) => a - b)) {
    gapTo(line);
    pieces.push({ line });
    next = line + 1;
  }
  gapTo(count);
  return pieces;
}
