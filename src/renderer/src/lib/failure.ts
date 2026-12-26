// One way to say that an action failed: the app's own coded message when it
// gave one, else what the user tried ("Failed to add the transaction.").
// Never the raw error text, which could hold transaction data.

import { toast } from "sonner";
import { s } from "@/strings";
import { ApiError } from "./api";

/** `about` names what failed when several run at once: "Cal: Login timed out." */
export function showFailure(error: unknown, what: string, about?: string): void {
  const prefix = about ? `${about}: ` : "";
  if (error instanceof ApiError) toast.error(prefix + error.message);
  else toast.error(prefix + what, { description: s.errors.tryAgain });
}
