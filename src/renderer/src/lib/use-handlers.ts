// Handlers for a long list: the same object on every render, always running the
// newest version of each function. A row wrapped in `memo` then redraws only
// when its own data changes, not on every key press on the page.

import { useLayoutEffect, useRef, useState } from "react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any function fits; each keeps its own type through T.
type Handlers = Record<string, (...args: any[]) => unknown>;

/** The names in `handlers` must be the same on every render. */
export function useHandlers<T extends Handlers>(handlers: T): T {
  const latest = useRef(handlers);
  useLayoutEffect(() => {
    latest.current = handlers;
  });
  const [stable] = useState(
    // The ref is read when a handler runs, not here.
    // eslint-disable-next-line react-hooks/refs
    () => Object.fromEntries(Object.keys(handlers).map((name) => [name, (...args: unknown[]) => latest.current[name]?.(...args)])) as T,
  );
  return stable;
}
