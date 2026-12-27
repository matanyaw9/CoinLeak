// A small "i" that explains the words beside it: point at it, or Tab to it and
// press Enter. For what a user may wonder about but does not need every time.

import { Info } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function InfoPoint({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        aria-label={label}
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full align-middle text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:text-foreground"
      >
        <Info className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="center" side="top" className="w-80 space-y-1.5 text-xs leading-relaxed text-pretty">
        {children}
      </PopoverContent>
    </Popover>
  );
}
