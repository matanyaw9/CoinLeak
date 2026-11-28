// When categories change places (a drop, the Move dialog), the lines slide to
// where they now are instead of jumping (F100, View Transitions API). Every
// line needs its own `view-transition-name`. No sliding with "reduce motion".

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { Category } from "@shared/types";

/** Which categories there are, in what order and inside what: a change here moves lines. */
export const placesOf = (list: Category[]): string => list.map((c) => `${c.id}:${c.parentId}`).join();

/** The list to draw: `list`, except that a change of places waits to be slid into. */
export function useSliding(list: Category[] | undefined): Category[] | undefined {
  const [shown, setShown] = useState(list);
  const moved = list !== undefined && shown !== undefined && placesOf(list) !== placesOf(shown);
  if (!moved && shown !== list) setShown(list);

  useEffect(() => {
    if (!moved) return;
    const slide = () => {
      // Sliding lines are painted over everything else, so a closing dialog goes
      // first. Focus is then back on the moved line's button and follows the line.
      if (document.querySelector("[data-slot='dialog-content']")) return void (timer = window.setTimeout(slide, 50));
      const draw = () => flushSync(() => setShown(list));
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) draw();
      else document.startViewTransition(draw);
    };
    let timer = window.setTimeout(slide);
    return () => clearTimeout(timer);
  }, [moved, list]);

  return moved ? shown : list;
}
