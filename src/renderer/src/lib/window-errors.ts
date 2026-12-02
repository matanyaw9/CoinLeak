// Tells main that the window failed (spec 47, F101): only which kind and which
// page, never the error, its message or its stack.

import { ROUTE_NAMES, type RouteName, type WindowFailure } from "@shared/types";
import { call } from "./api";

/** The page a hash path such as "/transactions" is on. "/" is home, anything unknown is "other". */
export function routeNameOf(path: string): RouteName {
  const first = path.split(/[?#]/)[0]?.split("/")[1] ?? "";
  if (first === "") return "home";
  return ROUTE_NAMES.find((name) => name === first && name !== "home" && name !== "other") ?? "other";
}

/** The window uses a hash router, so the page is the hash: "#/rules?x=1". */
function currentRoute(): RouteName {
  if (typeof window === "undefined") return "other";
  return routeNameOf(window.location.hash.replace(/^#/, ""));
}

export function reportWindowFailure(failure: WindowFailure): void {
  try {
    call("diag:windowError", { failure, route: currentRoute() }).catch(() => undefined);
  } catch {
    // Reporting must never cause a second failure.
  }
}
