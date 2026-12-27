// "What's new" (spec 69): a small window in the middle, once after an update,
// and again from Settings, About. Its words are `s.whatsNew`; for a version
// with news, change those, NEWS_VERSION and the picture on top.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Search, Zap, type LucideIcon } from "lucide-react";
import { NEWS_VERSION } from "@shared/types";
import { s } from "@/strings";
import { cn } from "@/lib/utils";
import { call } from "@/lib/api";
import { showFailure } from "@/lib/failure";
import { queryKey } from "@/lib/query-keys";
import { hashParam } from "@/lib/shot";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Logo } from "@/components/layout/logo";

const t = s.whatsNew;
const ICONS: LucideIcon[] = [Zap, Search, CalendarDays];

/** Over whatever screen is up, when main says an update has news not seen yet. */
export function WhatsNewPrompt() {
  const { data: due } = useQuery({ queryKey: queryKey("news:due"), queryFn: () => call("news:due", undefined), staleTime: Infinity });
  const [closed, setClosed] = useState(false);
  // Screenshot aid: `?shot=whats-new`.
  const shot = hashParam("shot") === "whats-new";
  if (closed || !(due || shot)) return null;
  return (
    <WhatsNewDialog
      still={shot}
      onClose={() => {
        setClosed(true);
        call("news:seen", undefined).catch(() => undefined);
      }}
    />
  );
}

/** `still`: no movement, for screenshots. */
export function WhatsNewDialog({ onClose, still = false }: { onClose: () => void; still?: boolean }) {
  const rise = (step: number) =>
    still ? {} : { className: "animate-in fade-in slide-in-from-bottom-2 fill-mode-both duration-500 motion-reduce:animate-none", style: { animationDelay: `${200 + step * 90}ms` } };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg" closeLabel={t.close}>
        <div className="min-h-0 overflow-y-auto">
          <SplitBill still={still} />
          <div className="px-8 pt-6">
            <DialogTitle className="text-[28px] text-balance">{t.title}</DialogTitle>
            <DialogDescription className="mt-2 text-[15px] leading-relaxed text-pretty">{t.body}</DialogDescription>
            <ul className="mt-5 space-y-3.5">
              {t.items.map((item, i) => {
                const Icon = ICONS[i] ?? Zap;
                return (
                  <li key={item.title} {...rise(i + 3)}>
                    <div className="flex gap-3.5">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                        <Icon className="size-4.5" strokeWidth={1.75} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{item.title}</p>
                        <p className="text-sm text-pretty text-muted-foreground">{item.body}</p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-5 text-xs leading-relaxed text-pretty text-muted-foreground">{t.otherComputer}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 px-8 pt-4 pb-6">
          <Button variant="ghost" className="-ms-3 text-muted-foreground" onClick={() => void openNotes()}>
            {t.all}
          </Button>
          <Button size="lg" onClick={onClose}>
            {t.start}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

async function openNotes(): Promise<void> {
  try {
    await call("app:openLink", { link: "releases" });
  } catch (e) {
    showFailure(e, s.about.failed);
  }
}

/** A dinner for three comes apart, and only the user's part stays lit. Decoration: the text below says it too. */
function SplitBill({ still }: { still: boolean }) {
  const p = t.picture;
  return (
    <div aria-hidden data-still={still || undefined} className="split-bill bg-primary/12 px-8 pt-7 pb-6">
      <div className="flex items-center gap-2 text-xs font-medium">
        <Logo className="size-5" />
        {t.eyebrow(NEWS_VERSION)}
      </div>
      <div className="mt-5 flex items-baseline justify-between text-sm">
        <span className="font-medium">{p.bill}</span>
        <span className="num text-muted-foreground">{p.total}</span>
      </div>
      <div className="mt-2 flex">
        {p.parts.map((part, i) => (
          <div
            key={part.who}
            className={cn(
              "split-part flex-1 border px-3.5 py-3",
              i === 0 ? "border-primary bg-primary text-primary-foreground" : "border-dashed border-primary/40 bg-card/60 text-muted-foreground",
            )}
          >
            <p className="text-xs">{part.who}</p>
            <p className={cn("num text-lg", i === 0 && "font-semibold")}>{part.share}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
