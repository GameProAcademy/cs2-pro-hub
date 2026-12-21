/**
 * CS2 PRO TIMES — quick LFT controls shown on /team (player hub) and next to the search field on
 * /teams: the public-profile switch (same shared state as /profile and the LFT tab) and a button
 * that opens the "Procurando time (LFT)" tab of /teams. Same height as the /teams search (h-11).
 */
import { Link } from "@tanstack/react-router";
import { GraduationCap } from "lucide-react";

import { usePublicProfileSetting } from "@/components/profile/PublicProfileToggle";
import { Switch } from "@/components/ui/switch";
import { useT, type TranslationKey } from "@/i18n";
import { cn } from "@/lib/utils";

const btn =
  "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-primary/60 px-4 text-sm font-semibold text-primary transition-colors hover:bg-primary/10";

export function LftQuickControls({
  onEdit,
  className,
}: {
  /** On /teams: switch to the LFT tab in place. Elsewhere: link to /teams?tab=lft. */
  onEdit?: () => void;
  className?: string;
}) {
  const t = useT();
  const { q, m, isPublic } = usePublicProfileSetting();
  const label = t("team.lft.editProfile" as TranslationKey);
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)} data-lft-quick>
      {q.data && !q.data.hasPlayer ? null : (
        <label
          className="inline-flex h-11 shrink-0 items-center gap-3 rounded-md border border-border bg-background px-3"
          data-lft-quick-public
        >
          <span className="text-sm font-medium text-foreground">
            {t("vgl5.pub.settings.title")}
          </span>
          <Switch
            checked={isPublic}
            disabled={!q.data || m.isPending}
            onCheckedChange={(v) => m.mutate(v)}
            aria-label={t("vgl5.pub.settings.toggle")}
          />
        </label>
      )}
      {onEdit ? (
        <button type="button" onClick={onEdit} className={btn} data-lft-quick-edit>
          <GraduationCap className="size-4" aria-hidden />
          {label}
        </button>
      ) : (
        <Link to="/teams" search={{ tab: "lft" }} className={btn} data-lft-quick-edit>
          <GraduationCap className="size-4" aria-hidden />
          {label}
        </Link>
      )}
      {m.isError ? (
        <p role="alert" className="w-full text-xs text-destructive">
          {t("vgl5.pub.settings.error")}
        </p>
      ) : null}
    </div>
  );
}
