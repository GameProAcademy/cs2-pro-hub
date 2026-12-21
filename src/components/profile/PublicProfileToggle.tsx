/**
 * Missão 3 (Frente 9) — the public-profile switch, shared by /profile (PublicProfileCard) and the
 * LFT card on /teams. One query key and one server function, so both places always show the
 * same state; switching it also refreshes the LFT data (listing depends on it, server-checked).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { setLftLookingAfterPublicOn } from "@/components/team/lftAutoLooking";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n";
import {
  getMyPublicProfileSettings,
  setMyPublicProfile,
  type PublicProfileSettings,
} from "@/lib/publicProfile.functions";
import { cn } from "@/lib/utils";

export const PUBLIC_PROFILE_SETTINGS_KEY = ["public-profile-settings"] as const;

export function usePublicProfileSetting() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: PUBLIC_PROFILE_SETTINGS_KEY,
    queryFn: () => getMyPublicProfileSettings(),
  });
  const m = useMutation({
    mutationFn: (isPublic: boolean) => setMyPublicProfile({ data: { isPublic } }),
    onSuccess: (next: PublicProfileSettings) => {
      qc.setQueryData(PUBLIC_PROFILE_SETTINGS_KEY, next);
      if (next.publicId) void qc.invalidateQueries({ queryKey: ["public-profile", next.publicId] });
      // the LFT listing depends on the public profile; turning it on also selects
      // "Procurando time", whatever status was selected before (owner decision, 21/12/2026)
      if (next.isPublic) void setLftLookingAfterPublicOn(qc);
      else {
        void qc.invalidateQueries({ queryKey: ["team", "my-lft"] });
        void qc.invalidateQueries({ queryKey: ["team", "finder"] });
      }
    },
  });
  const isPublic = m.isPending ? m.variables === true : q.data?.isPublic === true;
  return { q, m, isPublic };
}

/** Compact row: label, state and the switch (used inside the LFT card). */
export function PublicProfileToggle({ className }: { className?: string }) {
  const t = useT();
  const { q, m, isPublic } = usePublicProfileSetting();
  if (q.data && !q.data.hasPlayer)
    return <p className="text-sm text-muted-foreground">{t("vgl5.pub.settings.noPlayer")}</p>;
  return (
    <div className={cn("space-y-1", className)} data-public-profile-toggle>
      <label className="flex items-center justify-between gap-3 rounded-md border border-border bg-background/60 px-3 py-2">
        <span className="min-w-0">
          <span className="block text-sm font-medium text-foreground">
            {t("vgl5.pub.settings.title")}
          </span>
          <span className="block text-xs text-muted-foreground">
            {isPublic ? t("vgl5.pub.settings.on") : t("vgl5.pub.settings.off")}
          </span>
        </span>
        <Switch
          checked={isPublic}
          disabled={!q.data || m.isPending}
          onCheckedChange={(v) => m.mutate(v)}
          aria-label={t("vgl5.pub.settings.toggle")}
        />
      </label>
      {m.isError ? (
        <p role="alert" className="text-xs text-destructive">
          {t("vgl5.pub.settings.error")}
        </p>
      ) : null}
    </div>
  );
}
