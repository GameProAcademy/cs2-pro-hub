/**
 * VGL 5.2 (12): "Conta Gamers Club" on the profile — same frame and weight as Steam and FACEIT.
 * The player saves the public profile link (validated by the same pure parser on both sides).
 * Honest state: a saved link is "link informado", never "verified"; automatic collection stays
 * blocked and the app never fetches the page.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Info } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { GamersClubMark } from "@/components/brand/BrandIcons";
import { ToneBadge } from "@/components/common/VisualBadges";
import { AccountShell } from "@/components/integrations/AccountShell";
import {
  ConnectionResultDialog,
  type ConnectionResult,
} from "@/components/integrations/ConnectionResultDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n, useT } from "@/i18n";
import { formatDateTime } from "@/lib/format";
import { parseGamersClubProfileUrl } from "@/lib/gamersclub/gamersclub.url";
import { getMyGamersClubLink, setMyGamersClubLink } from "@/lib/gamersclubLink.functions";

export const GC_LINK_QUERY_KEY = ["gamersclub", "link"] as const;

export function useGamersClubLink() {
  return useQuery({ queryKey: GC_LINK_QUERY_KEY, queryFn: () => getMyGamersClubLink() });
}

/**
 * VGLX: `children` renders the demo import INSIDE this card (one Gamers Club card: account link
 * + import), separated by a rule. The link form and the import flow are unchanged.
 */
export function GamersClubAccountCard({ children }: { children?: ReactNode } = {}) {
  const t = useT();
  const { intlTag } = useI18n();
  const queryClient = useQueryClient();
  const link = useGamersClubLink();
  const saved = link.data?.url ?? null;
  const [value, setValue] = useState("");
  useEffect(() => setValue(saved ?? ""), [saved]);
  const parsed = useMemo(
    () => (value.trim() === "" ? null : parseGamersClubProfileUrl(value)),
    [value],
  );
  const [popup, setPopup] = useState<ConnectionResult | null>(null);
  const save = useMutation({
    mutationFn: (url: string | null) => setMyGamersClubLink({ data: { url } }),
    onSuccess: (r, url) => {
      if (r.ok) queryClient.setQueryData(GC_LINK_QUERY_KEY, r.view);
      setPopup(
        r.ok
          ? { platform: "gamersclub", status: "success", removed: url === null }
          : { platform: "gamersclub", status: "error" },
      );
    },
    onError: () => setPopup({ platform: "gamersclub", status: "error" }),
  });
  const failed = save.data && !save.data.ok;
  const dirty = (parsed?.ok ? parsed.profile.canonicalProfileUrl : value.trim()) !== (saved ?? "");
  return (
    <>
      <ConnectionResultDialog result={popup} onClose={() => setPopup(null)} />
      <AccountShell
        platform="gamersclub"
        mark={<GamersClubMark className="size-6" />}
        title={t("vgl52.gc.title")}
        subtitle={t("vgl52.gc.subtitle")}
        status={
          <ToneBadge
            tone={saved ? "brand" : "neutral"}
            className="font-mono uppercase tracking-wider"
            data-gc-link-state={saved ? "declared" : "none"}
          >
            {saved ? t("vgl52.gc.state.declared") : t("vgl52.gc.state.none")}
          </ToneBadge>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (parsed && !parsed.ok) return;
            save.mutate(value.trim() === "" ? null : value.trim());
          }}
          data-gc-link-form
        >
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">{t("gc.urlLabel")}</span>
            <span className="flex flex-col gap-2 sm:flex-row sm:items-center" data-gc-url-row>
              <Input
                className="min-w-0 sm:flex-1"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="https://gamersclub.com.br/player/…"
                inputMode="url"
                spellCheck={false}
                aria-invalid={parsed !== null && !parsed.ok}
                disabled={link.isPending || !link.data?.hasPlayer}
              />
              <Button
                type="submit"
                className="shrink-0 sm:h-10"
                disabled={save.isPending || !dirty || (parsed !== null && !parsed.ok)}
                data-gc-save
              >
                {t("vgl52.gc.save")}
              </Button>
            </span>
          </label>
          {parsed !== null && !parsed.ok ? (
            <p className="text-xs text-destructive">{t("gc.invalidUrl")}</p>
          ) : null}
          {failed ? (
            <p role="alert" className="text-xs text-destructive">
              {t("vgl52.gc.saveError")}
            </p>
          ) : null}
          {link.data && !link.data.hasPlayer ? (
            <p className="text-xs text-muted-foreground">{t("vgl52.gc.noPlayer")}</p>
          ) : null}
          {saved ? (
            <div className="flex flex-wrap items-center gap-2">
              {saved ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={save.isPending}
                    onClick={() => {
                      setValue("");
                      save.mutate(null);
                    }}
                  >
                    {t("gc.remove")}
                  </Button>
                  <a
                    href={saved}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {t("vgl52.gc.open")}
                    <ExternalLink className="size-3" aria-hidden />
                  </a>
                </>
              ) : null}
            </div>
          ) : null}
          {saved && link.data?.setAt ? (
            <p className="font-mono text-xs text-muted-foreground">
              {t("vgl52.gc.savedAt").replace("{date}", formatDateTime(link.data.setAt, intlTag))}
            </p>
          ) : null}
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {t("vgl52.gc.notice")}
          </p>
        </form>
        {children ? (
          <div className="mt-6 border-t border-border/70 pt-5" data-gc-import-inside>
            {children}
          </div>
        ) : null}
      </AccountShell>
    </>
  );
}
