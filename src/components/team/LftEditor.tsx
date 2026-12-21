/**
 * CS2 PRO TIMES — the player's LFT ("procurando time") profile, in the "Procurando time (LFT)"
 * tab of /teams. Being listed requires the individual public profile (checked again in the RPC).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { PublicProfileToggle } from "@/components/profile/PublicProfileToggle";
import { DayChips, PeriodChips, RoleChips, toggle } from "@/components/team/FinderChips";
import { LanguageName } from "@/components/team/LanguageName";
import { useT, type TranslationKey } from "@/i18n";
import {
  COMPETITIVE_GOALS,
  TEAM_LANGUAGES,
  TEAM_REGIONS,
  type TeamErrorCode,
} from "@/lib/team/teamCore";
import {
  CS2_MAPS,
  getMyLft,
  LFT_STATUSES,
  saveMyLft,
  type FinderRole,
  type LftProfile,
} from "@/lib/team/teamFinder.functions";
import { EMPTY_LFT, MY_LFT_KEY } from "@/components/team/lftAutoLooking";
import { cn } from "@/lib/utils";

export { MY_LFT_KEY };

const EMPTY = EMPTY_LFT;

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";

function Form({ initial, publicProfile }: { initial: LftProfile; publicProfile: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const [d, setD] = useState<LftProfile>(initial);
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (v: LftProfile) => saveMyLft({ data: v }),
    onSuccess: (r) => {
      if (!r.ok) {
        setError(r.error);
        setSaved(false);
        return;
      }
      setError(null);
      setSaved(true);
      void qc.invalidateQueries({ queryKey: MY_LFT_KEY });
    },
  });
  const listed = d.status === "looking" || d.status === "open_to_offers";
  return (
    <div className="space-y-4" data-lft-editor>
      {/* 21/12/2026: two columns on wide screens — status, public switch and texts on the left;
 roles, schedule, maps, region, languages and starter/substitute on the right. */}
      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2" data-lft-columns>
        <div className="min-w-0 space-y-4" data-lft-col="left">
          <div className="grid grid-cols-2 gap-2">
            {LFT_STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={d.status === s}
                disabled={!publicProfile && (s === "looking" || s === "open_to_offers")}
                onClick={() => {
                  const next = { ...d, status: s };
                  setD(next);
                }}
                className={cn(
                  "min-h-10 rounded-md border px-2 text-xs font-semibold uppercase tracking-wide disabled:opacity-40",
                  d.status === s
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border text-muted-foreground",
                )}
                data-lft-status={s}
              >
                {t(`team.lft.status.${s}` as TranslationKey)}
              </button>
            ))}
          </div>
          {/* Missão 3 (F9): the real public-profile switch (same state as /profile), not a link. */}
          <PublicProfileToggle />
          {!publicProfile ? (
            <p className="text-sm text-muted-foreground">{t("team.lft.needPublic")}</p>
          ) : null}
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-foreground">{t("team.lft.title")}</span>
            <input
              className={field}
              value={d.title}
              maxLength={80}
              onChange={(e) => setD({ ...d, title: e.target.value })}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-foreground">{t("team.lft.bio")}</span>
            <textarea
              className={cn(field, "h-24 py-2")}
              value={d.bio}
              maxLength={1000}
              onChange={(e) => setD({ ...d, bio: e.target.value })}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-foreground">{t("team.lft.experience")}</span>
            <textarea
              className={cn(field, "h-20 py-2")}
              value={d.experience}
              maxLength={500}
              onChange={(e) => setD({ ...d, experience: e.target.value })}
            />
          </label>
        </div>
        <div className="min-w-0 space-y-4" data-lft-col="right">
          <div className="space-y-1 text-sm">
            <span className="font-medium text-foreground">{t("team.lft.primaryRole")}</span>
            <RoleChips
              selected={d.primaryRole ? [d.primaryRole] : []}
              onToggle={(r) =>
                setD({ ...d, primaryRole: d.primaryRole === r ? null : (r as FinderRole) })
              }
            />
          </div>
          <div className="space-y-1 text-sm">
            <span className="font-medium text-foreground">{t("team.lft.secondaryRoles")}</span>
            <RoleChips
              selected={d.secondaryRoles}
              onToggle={(r) =>
                setD((d) => ({
                  ...d,
                  secondaryRoles: toggle(d.secondaryRoles, r as FinderRole).slice(0, 4),
                }))
              }
            />
          </div>
          <div className="space-y-1 text-sm">
            <span className="font-medium text-foreground">{t("team.lft.days")}</span>
            <DayChips
              days={d.days}
              onToggle={(x) => setD((d) => ({ ...d, days: toggle(d.days, x) }))}
            />
            <PeriodChips
              periods={d.periods}
              onToggle={(x) =>
                setD((d) => ({
                  ...d,
                  periods: toggle(d.periods, x as LftProfile["periods"][number]),
                }))
              }
            />
          </div>
          <div className="space-y-1 text-sm">
            <span className="font-medium text-foreground">{t("team.lft.maps")}</span>
            <div className="flex flex-wrap gap-1">
              {CS2_MAPS.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={d.maps.includes(m)}
                  onClick={() => setD((d) => ({ ...d, maps: toggle(d.maps, m) }))}
                  className={cn(
                    "min-h-9 rounded border px-2 text-xs font-semibold uppercase",
                    d.maps.includes(m)
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border text-muted-foreground",
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">{t("team.act.f.region")}</span>
              <select
                className={field}
                value={d.region ?? ""}
                onChange={(e) =>
                  setD({ ...d, region: (e.target.value || null) as LftProfile["region"] })
                }
              >
                <option value="">—</option>
                {TEAM_REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {t(`team.region.${r}` as TranslationKey)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">{t("team.act.f.country")}</span>
              <input
                className={cn(field, "uppercase")}
                value={d.country ?? ""}
                maxLength={2}
                onChange={(e) =>
                  setD({
                    ...d,
                    country: e.target.value.replace(/[^A-Za-z]/g, "").toUpperCase() || null,
                  })
                }
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">{t("team.act.f.goal")}</span>
              <select
                className={field}
                value={d.goal ?? ""}
                onChange={(e) =>
                  setD({ ...d, goal: (e.target.value || null) as LftProfile["goal"] })
                }
              >
                <option value="">—</option>
                {COMPETITIVE_GOALS.map((g) => (
                  <option key={g} value={g}>
                    {t(`team.goal.${g}` as TranslationKey)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-1">
            {TEAM_LANGUAGES.map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={d.languages.includes(l)}
                onClick={() => setD((d) => ({ ...d, languages: toggle(d.languages, l) }))}
                className={cn(
                  "min-h-9 rounded border px-2.5 text-sm font-medium",
                  d.languages.includes(l)
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border text-muted-foreground",
                )}
                data-team-language={l}
              >
                <LanguageName code={l} />
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex min-h-9 items-center gap-2">
              <input
                type="checkbox"
                checked={d.wantsStarter}
                onChange={(e) => setD({ ...d, wantsStarter: e.target.checked })}
              />
              {t("team.lft.wantsStarter")}
            </label>
            <label className="flex min-h-9 items-center gap-2">
              <input
                type="checkbox"
                checked={d.wantsSubstitute}
                onChange={(e) => setD({ ...d, wantsSubstitute: e.target.checked })}
              />
              {t("team.lft.wantsSubstitute")}
            </label>
          </div>
        </div>
      </div>
      <button
        type="button"
        className="min-h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        disabled={save.isPending || (listed && !publicProfile)}
        onClick={() => save.mutate(d)}
        data-lft-save
      >
        {t("team.set.save")}
      </button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`team.err.${error}` as TranslationKey)}
        </p>
      ) : saved ? (
        <p role="status" className="text-sm text-primary">
          {t("team.set.saved")}
        </p>
      ) : null}
    </div>
  );
}

export function LftEditor() {
  const q = useQuery({ queryKey: MY_LFT_KEY, queryFn: () => getMyLft() });
  if (q.isLoading || !q.data) return <div className="h-24 animate-pulse rounded-lg bg-muted/30" />;
  return (
    <Form
      initial={q.data.lft ?? EMPTY}
      publicProfile={q.data.publicProfile}
      key={JSON.stringify(q.data.lft)}
    />
  );
}
