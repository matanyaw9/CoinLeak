// While a category is dragged, the page scrolls when the pointer is near the
// top or bottom edge of the scrolling area, faster the closer it gets, so a
// category can be dropped into a group further down (owner, 2026-12-05).

import { useEffect } from "react";

/** How close to an edge, in pixels, scrolling starts. */
const EDGE = 80;
/** Pixels a frame at the very edge. */
const FASTEST = 18;

/** How far to scroll this frame for a pointer at `y` in an area from `top` to `bottom`: below zero is up. */
export function scrollStep(y: number, top: number, bottom: number): number {
  if (y < top + EDGE) return -Math.ceil(FASTEST * Math.min(1, (top + EDGE - y) / EDGE));
  if (y > bottom - EDGE) return Math.ceil(FASTEST * Math.min(1, (y - (bottom - EDGE)) / EDGE));
  return 0;
}

export function useDragScroll(dragging: boolean): void {
  useEffect(() => {
    if (!dragging) return;
    // The app shell's <main> is what scrolls.
    const area = document.querySelector("main");
    if (!area) return;
    let y: number | null = null;
    let frame = 0;
    const onDragOver = (e: DragEvent) => {
      y = e.clientY;
    };
    // Every frame, not only on dragover: the pointer may rest at the edge.
    const tick = () => {
      if (y !== null) {
        const box = area.getBoundingClientRect();
        const step = scrollStep(y, box.top, box.bottom);
        if (step !== 0) area.scrollBy(0, step);
      }
      frame = requestAnimationFrame(tick);
    };
    // Capture: the drop targets stop the event before it would bubble up here.
    window.addEventListener("dragover", onDragOver, true);
    frame = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("dragover", onDragOver, true);
      cancelAnimationFrame(frame);
    };
  }, [dragging]);
}
