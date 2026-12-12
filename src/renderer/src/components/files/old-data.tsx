// Profiles from before CoinLeak files (spec 57), on the start screen: each is
// saved where the user says. One Tab stop: arrows move, Enter saves.

import type { OldProfile } from "@shared/types";
import { s } from "@/strings";
import { useRoving } from "@/lib/roving";
import { Button } from "@/components/ui/button";
import { Card, Label } from "@/components/common/card";
import { saveOldProfile } from "./file-actions";

const t = s.file.old;

export function OldData({ profiles }: { profiles: OldProfile[] }) {
  const { list, item } = useRoving(profiles.map((p) => p.id));
  return (
    <Card>
      <Label>{t.title}</Label>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t.body}</p>
      <ul ref={list} className="mt-3 divide-y divide-border rounded-2xl border border-border">
        {profiles.map((profile, i) => (
          <li key={profile.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block truncate text-sm font-medium">
                {profile.name}
              </span>
              <span className="block text-xs text-muted-foreground">
                {profile.transactions === null ? t.unreadable : t.transactions(profile.transactions)}
              </span>
            </span>
            <Button {...item(i)} size="sm" aria-label={t.saveLabel(profile.name)} onClick={() => saveOldProfile(profile.id)}>
              {t.save}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
