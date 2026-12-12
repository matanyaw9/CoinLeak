// The open file's state (spec 56), pushed by main as it changes: its name,
// saved state, the recent list and notices to say once.

import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { FileState } from "@shared/types";
import { call, listen } from "@/lib/api";
import { queryKey } from "@/lib/query-keys";
import { hashParam } from "@/lib/shot";
import { shotState } from "./file-shot";

export function useFileState(): { data: FileState | undefined; isError: boolean } {
  const query = useQuery({ queryKey: queryKey("file:state"), queryFn: () => call("file:state", undefined) });
  const data = query.data && shotState(query.data, hashParam("shot"));
  return { data, isError: query.isError };
}

/** Keeps the state up to date with what main says. Used once, by the file host. */
export function useFileEvents(): void {
  const client = useQueryClient();
  useEffect(() => {
    return listen("file:state", (state) => client.setQueryData(queryKey("file:state"), state));
  }, [client]);
}
