/**
 * VGL 6.0 — Meu jogo → Arsenal (/arsenal). Reads the player's own rows once; every filter is
 * applied in the browser by `buildArsenal` (deterministic, no extra request).
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";

import {
  AdvancedSection,
  ArsenalHighlights,
  ArsenalSummary,
  CoverageNotes,
  DeathsSection,
  FeatsSection,
  MethodNote,
  PistolHighlights,
  WeaponArt,
  WeaponRanking,
  useWeaponName,
  type ArsenalSort,
} from "@/components/arsenal/Arsenal";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/States";
import { AskCoachButton } from "@/components/coach/AskCoachButton";
import { PageHeader } from "@/components/common/PageHeader";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import {
  ARSENAL_CATEGORIES,
  PISTOL_RANKING_LIMIT,
  buildArsenal,
  topPistols,
  type ArsenalCategory,
  type ArsenalFilters,
  type ArsenalReport,
  type Side,
} from "@/lib/arsenal/arsenal";
import { decodeKills, decodeUsage, type ArsenalPayload } from "@/lib/arsenal/transport";
import { getMyArsenal } from "@/lib/arsenal.functions";
import { mapDisplayName } from "@/lib/cs2/maps";
import { fill, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export const ARSENAL_QUERY_KEY = ["arsenal", "me"] as const;

export function useArsenal() {
  return useQuery({
    queryKey: ARSENAL_QUERY_KEY,
    queryFn: () => getMyArsenal(),
    staleTime: 5 * 60_000,
  });
}

export function useArsenalReport(payload: ArsenalPayload | undefined, filters: ArsenalFilters) {
  const rows = useMemo(
    () => (payload ? { k: decodeKills(payload.k), u: decodeUsage(payload.u) } : null),
    [payload],
  );
  return useMemo(
    () => (payload && rows ? buildArsenal(payload.metas, rows.k, rows.u, filters) : null),
    [payload, rows, filters],
  );
}

type Period = "all" | "30" | "90";

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  name,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  name: string;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
      <span className="font-mono uppercase tracking-[0.12em]">{label}</span>
      <select
        name={name}
        className="h-10 min-w-0 rounded-md border border-border bg-background px-2 text-sm text-foreground"
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        data-arsenal-filter={name}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** "Top 5 of N pistols" note when the ranking is capped (the data itself stays complete). */
function pistolLimitNote(r: ArsenalReport, t: (k: TranslationKey) => string): string | null {
  const total = r.weapons.filter((w) => w.category === "pistol").length;
  return total > PISTOL_RANKING_LIMIT
    ? fill(t("vgl6f.pistols.limited"), { shown: PISTOL_RANKING_LIMIT, total })
    : null;
}

export function RealArsenalPage() {
  const t = useT();
  const q = useArsenal();
  return (
    <AppShell>
      <div className="space-y-8" data-arsenal-page>
        <PageHeader
          eyebrow={t("vgl6.eyebrow")}
          title={t("vgl6.title")}
          description={t("vgl6.description")}
          actions={
            <AskCoachButton label={t("vgl71.ask.arsenal")} draft={t("vgl71.ask.arsenal.draft")} />
          }
        />
        {q.isPending ? (
          <LoadingState />
        ) : q.isError || !q.data ? (
          <ErrorState
            title={t("real.error.title")}
            description={t("real.error.description")}
            onRetry={() => void q.refetch()}
          />
        ) : (
          <ArsenalContent payload={q.data} />
        )}
      </div>
    </AppShell>
  );
}

function ArsenalContent({ payload }: { payload: ArsenalPayload }) {
  const t = useT();
  const { intlTag } = useI18n();
  const name = useWeaponName();
  const [period, setPeriod] = useState<Period>("all");
  const [map, setMap] = useState("");
  const [side, setSide] = useState<"" | Side>("");
  const [matchId, setMatchId] = useState("");
  const [category, setCategory] = useState<"" | ArsenalCategory>("");
  const [sort, setSort] = useState<ArsenalSort>("kills");
  const [pistolSort, setPistolSort] = useState<ArsenalSort>("kills");
  // The "since" date is fixed per session (no clock reads during render).
  const [now] = useState(() => Date.now());
  const filters = useMemo<ArsenalFilters>(
    () => ({
      map: map || null,
      side: side || null,
      matchId: matchId || null,
      category: category || null,
      since: period === "all" ? null : new Date(now - Number(period) * 86_400_000).toISOString(),
    }),
    [map, side, matchId, category, period, now],
  );
  const all = useArsenalReport(payload, {});
  const r = useArsenalReport(payload, filters);
  if (!r || !all) return null;
  if (all.matches === 0)
    return (
      <div className="space-y-4">
        <EmptyState
          title={t("vgl6.empty.title")}
          description={t("vgl6.empty.description")}
          action={
            <Button asChild>
              <Link to="/upload">{t("vgl6.empty.cta")}</Link>
            </Button>
          }
        />
        <CoverageNotes r={all} imported={payload.importedMatches} capped={payload.capped} />
      </div>
    );
  const hero = all.highlights.mostUsed ?? all.highlights.mostKills;
  const filtered = Boolean(map || side || matchId || category || period !== "all");
  const reset = () => {
    setPeriod("all");
    setMap("");
    setSide("");
    setMatchId("");
    setCategory("");
  };
  const matches = [...payload.metas].sort((a, b) => b.playedAt.localeCompare(a.playedAt));
  return (
    <div className="space-y-6">
      {/* Hero: the signature weapon over a HUD band. */}
      <section
        className="surface-panel vgl-grid relative isolate overflow-hidden rounded-2xl border border-primary/30 p-5 sm:p-8"
        data-arsenal-hero
      >
        <span
          aria-hidden
          className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary to-transparent"
        />
        {hero ? (
          <WeaponArt
            weapon={hero.weapon}
            category={hero.category}
            className="pointer-events-none absolute -right-6 top-1/2 -z-10 h-40 w-[26rem] -translate-y-1/2 text-primary opacity-20 sm:h-56 sm:w-[36rem]"
          />
        ) : null}
        <p className="font-mono text-xs uppercase tracking-[0.24em] text-primary">
          {t("vgl6.hl.mostUsed")}
        </p>
        <p className="mt-1 font-display text-4xl font-semibold uppercase leading-none sm:text-6xl">
          {hero ? name(hero.weapon) : "—"}
        </p>
        <div className="mt-6">
          <ArsenalSummary r={r} />
        </div>
      </section>

      {/* Filters */}
      <section
        className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-card/60 p-4 sm:grid-cols-3 lg:grid-cols-6"
        aria-label={t("vgl6.f.category")}
        data-arsenal-filters
      >
        <Select
          name="period"
          label={t("vgl6.f.period")}
          value={period}
          onChange={setPeriod}
          options={[
            { value: "all", label: t("vgl6.f.all") },
            { value: "30", label: t("vgl6.f.30") },
            { value: "90", label: t("vgl6.f.90") },
          ]}
        />
        <Select
          name="map"
          label={t("vgl6.f.map")}
          value={map}
          onChange={setMap}
          options={[
            { value: "", label: t("vgl6.f.allMaps") },
            ...all.maps.map((m) => ({ value: m, label: mapDisplayName(m) })),
          ]}
        />
        <Select
          name="side"
          label={t("vgl6.f.side")}
          value={side}
          onChange={setSide}
          options={[
            { value: "", label: t("vgl6.f.bothSides") },
            { value: "CT", label: "CT" },
            { value: "T", label: "TR" },
          ]}
        />
        <Select
          name="match"
          label={t("vgl6.f.match")}
          value={matchId}
          onChange={setMatchId}
          options={[
            { value: "", label: t("vgl6.f.allMatches") },
            ...matches.map((m) => ({
              value: m.matchId,
              label: `${mapDisplayName(m.map)} · ${formatDate(m.playedAt, intlTag)}`,
            })),
          ]}
        />
        <Select
          name="category"
          label={t("vgl6.f.category")}
          value={category}
          onChange={setCategory}
          options={[
            { value: "", label: t("vgl6.cat.all") },
            ...ARSENAL_CATEGORIES.map((c) => ({
              value: c,
              label: t(`vgl6.cat.${c}` as TranslationKey),
            })),
          ]}
        />
        <div className="flex items-end">
          <Button
            type="button"
            variant="ghost"
            disabled={!filtered}
            onClick={reset}
            className={cn("w-full gap-1.5", !filtered && "opacity-50")}
            data-arsenal-reset
          >
            <RotateCcw className="size-3.5" aria-hidden />
            {t("vgl6.f.reset")}
          </Button>
        </div>
      </section>

      <CoverageNotes r={r} imported={payload.importedMatches} capped={payload.capped} />
      <ArsenalHighlights r={r} />
      <WeaponRanking
        id="ranking"
        icon="rifle"
        title={t("vgl6.rank.title")}
        subtitle={t("vgl6.rank.subtitle")}
        empty={t("vgl6.rank.empty")}
        rows={r.weapons}
        sort={sort}
        onSort={setSort}
        initialVisible={7}
      />
      <WeaponRanking
        id="pistols"
        icon="pistol"
        title={t("vgl6.pistols.title")}
        subtitle={t("vgl6.pistols.subtitle")}
        empty={t("vgl6.pistols.empty")}
        rows={topPistols(r.weapons)}
        sort={pistolSort}
        onSort={setPistolSort}
        extra={<PistolHighlights r={r} />}
        note={pistolLimitNote(r, t)}
      />
      <DeathsSection r={r} />
      <FeatsSection r={r} />
      <AdvancedSection r={r} />
      <MethodNote />
    </div>
  );
}

/** Reused by the Match Room "Armas" tab: the same report scoped to one match. */
export function ArsenalMatchBody({ payload }: { payload: ArsenalPayload }) {
  const t = useT();
  const r: ArsenalReport | null = useArsenalReport(payload, {});
  const [sort, setSort] = useState<ArsenalSort>("kills");
  const [pistolSort, setPistolSort] = useState<ArsenalSort>("kills");
  if (!r) return null;
  if (r.matches === 0)
    return <EmptyState title={t("room.tab.weapons")} description={t("vgl6.match.empty")} />;
  return (
    <div className="space-y-6" data-match-weapons>
      <ArsenalSummary r={r} />
      <CoverageNotes r={r} imported={0} capped={0} />
      <ArsenalHighlights r={r} />
      <WeaponRanking
        id="match-weapons"
        icon="rifle"
        title={t("vgl6.rank.title")}
        subtitle={t("vgl6.rank.subtitle")}
        empty={t("vgl6.rank.empty")}
        rows={r.weapons}
        sort={sort}
        onSort={setSort}
      />
      <WeaponRanking
        id="match-pistols"
        icon="pistol"
        title={t("vgl6.pistols.title")}
        subtitle={t("vgl6.pistols.subtitle")}
        empty={t("vgl6.pistols.empty")}
        rows={r.weapons.filter((w) => w.category === "pistol")}
        sort={pistolSort}
        onSort={setPistolSort}
      />
      <DeathsSection r={r} showLink={false} />
      <FeatsSection r={r} />
      <AdvancedSection r={r} showLinks={false} />
      <MethodNote />
    </div>
  );
}
