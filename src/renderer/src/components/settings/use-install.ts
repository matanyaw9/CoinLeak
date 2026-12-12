// What this run can install or uninstall (spec 58), asked of main each time it is shown.

import { useQuery } from "@tanstack/react-query";
import type { InstallState } from "@shared/types";
import { call } from "@/lib/api";
import { queryKey } from "@/lib/query-keys";
import { hashParam } from "@/lib/shot";
import { shotInstallState } from "./install-shot";

export function useInstallState(): InstallState | undefined {
  const query = useQuery({ queryKey: queryKey("install:state"), queryFn: () => call("install:state", undefined), staleTime: 0 });
  return shotInstallState(hashParam("shot")) ?? query.data;
}
