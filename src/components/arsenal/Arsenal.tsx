/**
 * VGL 6.0 — Arsenal UI: weapon art, highlight cards, rankings, deaths, fun facts, more stats.
 * Presentation only: every number comes from `buildArsenal` (arsenal-v1) as is; a missing
 * figure renders "—" or an explicit state, never 0.
 */
import { Link } from "@tanstack/react-router";
import { ChevronDown, Crosshair, ExternalLink, Info } from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";

import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { ShowMoreButton, useShowMore } from "@/components/common/ShowMore";
import { MapEmblem } from "@/components/cs2/Cs2Art";
import { weaponDisplayName } from "@/components/common/GameVisuals";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import {
  ARSENAL_CATEGORIES,
  EFFICIENCY_MIN_DAMAGE_EVENTS,
  EFFICIENCY_MIN_ROUNDS,
  type ArsenalCategory,
  type ArsenalFeat,
  type ArsenalReport,
  type DeathWeaponStats,
  type WeaponStats,
} from "@/lib/arsenal/arsenal";
import { mapDisplayName } from "@/lib/cs2/maps";
import { NOT_AVAILABLE_MARK, fill, formatDate, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

// ── weapon identity ───────────────────────────────────────────────────────────────────────────

const ART = new Set([
  "ak47",
  "aug",
  "awp",
  "bizon",
  "cz75a",
  "deagle",
  "elite",
  "famas",
  "fiveseven",
  "g3sg1",
  "galilar",
  "glock",
  "hkp2000",
  "knife",
  "m249",
  "m4a1",
  "m4a1_silencer",
  "mac10",
  "mag7",
  "mp5sd",
  "mp7",
  "mp9",
  "negev",
  "nova",
  "p250",
  "p90",
  "revolver",
  "sawedoff",
  "scar20",
  "sg556",
  "ssg08",
  "taser",
  "tec9",
  "ump45",
  "usp_silencer",
  "xm1014",
]);

/** In Arsenal names (resolved, kill/shot naming) "m4a1" IS the M4A4 and "hkp2000" the P2000. */
export function useWeaponName() {
  const t = useT();
  return (w: string | null | undefined): string => {
    if (!w) return NOT_AVAILABLE_MARK;
    if (w === "m4a1") return "M4A4";
    if (w === "hkp2000") return "P2000";
    if (w === "knife") return t("vgl6.weapon.knife");
    if (w === "taser") return t("vgl6.weapon.taser");
    return weaponDisplayName(w);
  };
}

const CAT_ICON: Record<ArsenalCategory, GameIconName> = {
  rifle: "rifle",
  sniper: "sniper",
  smg: "smg",
  shotgun: "heavy",
  machinegun: "heavy",
  pistol: "pistol",
  special: "knife",
};

/** Weapon silhouette (local SVG as a tinted mask); class pictogram when there is no art. */
export function WeaponArt({
  weapon,
  className,
  category,
}: {
  weapon: string | null | undefined;
  className?: string;
  category?: ArsenalCategory | null | undefined;
}) {
  if (weapon && ART.has(weapon)) {
    const src = `/cs2/weapons/${weapon}.svg`;
    return (
      <span
        aria-hidden
        className={cn("inline-block shrink-0 bg-current", className)}
        style={{
          WebkitMaskImage: `url(${src})`,
          maskImage: `url(${src})`,
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
          WebkitMaskSize: "contain",
          maskSize: "contain",
        }}
        data-weapon-art={weapon}
      />
    );
  }
  return (
    <span aria-hidden className={cn("inline-flex items-center justify-center", className)}>
      <GameIcon name={category ? CAT_ICON[category] : "crosshair"} className="size-6" />
    </span>
  );
}

// ── small pieces ──────────────────────────────────────────────────────────────────────────────

export function HudPanel({
  id,
  icon,
  title,
  subtitle,
  actions,
  children,
  className,
}: {
  id: string;
  icon: GameIconName;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby={`arsenal-${id}`}
      className={cn(
        "surface-panel vgl-grid relative isolate overflow-hidden rounded-xl border border-border p-4 sm:p-6",
        className,
      )}
      data-arsenal-section={id}
    >
      <span aria-hidden className="absolute left-0 top-0 h-0.5 w-24 bg-primary" />
      <span aria-hidden className="absolute left-0 top-0 h-10 w-0.5 bg-primary" />
      <header className="mb-5 flex flex-wrap items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary shadow-[0_0_20px_-6px_var(--primary)]">
          <GameIcon name={icon} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id={`arsenal-${id}`}
            className="font-display text-base font-semibold uppercase tracking-[0.14em] text-foreground"
          >
            {title}
          </h2>
          {subtitle ? (
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>
        {actions ? <div className="w-full sm:w-auto">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

function Label({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-primary">
      <span aria-hidden className="h-3 w-1 -skew-x-12 rounded-sm bg-primary" />
      {children}
    </h3>
  );
}

const pct = (v: number | null, intl: string) =>
  v === null ? NOT_AVAILABLE_MARK : `${formatNumber(v * 100, intl, 0)}%`;

// ── summary + highlight cards ─────────────────────────────────────────────────────────────────

export function ArsenalSummary({ r }: { r: ArsenalReport }) {
  const t = useT();
  const { intlTag } = useI18n();
  const cells: Array<[string, string, GameIconName]> = [
    [t("vgl6.sum.matches"), formatNumber(r.matches, intlTag, 0), "map"],
    [t("vgl6.sum.weapons"), formatNumber(r.weapons.length, intlTag, 0), "rifle"],
    [t("vgl6.sum.kills"), formatNumber(r.totals.kills, intlTag, 0), "kill"],
    [t("vgl6.sum.deaths"), formatNumber(r.totals.deaths, intlTag, 0), "skull"],
    [t("vgl6.sum.shots"), formatNumber(r.totals.shots, intlTag, 0), "crosshair"],
    [t("vgl6.sum.damage"), formatNumber(r.totals.damage, intlTag, 0), "fire"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6" data-arsenal-summary>
      {cells.map(([label, value, icon], i) => (
        <div
          key={label}
          className="vgl-rise rounded-lg border border-border bg-background/55 p-3"
          style={{ "--vgl-i": i } as CSSProperties}
        >
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <GameIcon name={icon} className="size-3.5 text-primary" />
            {label}
          </dt>
          <dd className="mt-1 font-display text-2xl font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function HighlightCard({
  label,
  hint,
  weapon,
  category,
  primary,
  lines,
  tone = "brand",
  empty,
  id,
}: {
  label: string;
  hint?: string;
  weapon: string | null;
  category?: ArsenalCategory | null | undefined;
  primary: string | null;
  lines: string[];
  tone?: "brand" | "danger";
  empty: string;
  id: string;
}) {
  const name = useWeaponName();
  return (
    <article
      className={cn(
        "group relative isolate flex min-h-40 flex-col overflow-hidden rounded-xl border bg-gradient-to-br p-4 transition-transform duration-200 hover:-translate-y-0.5",
        tone === "danger"
          ? "border-destructive/30 from-destructive/10 via-card to-card"
          : "border-primary/30 from-primary/10 via-card to-card",
      )}
      data-arsenal-highlight={id}
    >
      <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">{label}</p>
      {weapon ? (
        <>
          <WeaponArt
            weapon={weapon}
            category={category}
            className={cn(
              "pointer-events-none absolute -right-3 top-6 -z-10 h-20 w-44 opacity-25 transition-opacity group-hover:opacity-40",
              tone === "danger" ? "text-destructive" : "text-primary",
            )}
          />
          <p className="mt-2 font-display text-2xl font-semibold uppercase leading-tight">
            {name(weapon)}
          </p>
          {primary ? (
            <p
              className={cn(
                "mt-1 font-mono text-sm tabular-nums",
                tone === "danger" ? "text-destructive" : "text-primary",
              )}
            >
              {primary}
            </p>
          ) : null}
          <ul className="mt-auto space-y-0.5 pt-2 text-xs text-muted-foreground">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground" data-arsenal-highlight-empty>
          {empty}
        </p>
      )}
      {hint ? <p className="mt-2 text-xs text-muted-foreground/80">{hint}</p> : null}
    </article>
  );
}

export function ArsenalHighlights({ r }: { r: ArsenalReport }) {
  const t = useT();
  const { intlTag } = useI18n();
  const h = r.highlights;
  const none = t("vgl6.hl.none");
  const insufficient = fill(t("vgl6.hl.insufficient"), {
    events: EFFICIENCY_MIN_DAMAGE_EVENTS,
    rounds: EFFICIENCY_MIN_ROUNDS,
  });
  const n = (v: number) => formatNumber(v, intlTag, 0);
  const w = (s: WeaponStats) => [
    fill(t("vgl6.unit.matches"), { n: s.matches }),
    fill(t("vgl6.unit.rounds"), { n: s.rounds }),
  ];
  const eff = (s: WeaponStats | null) =>
    s
      ? {
          weapon: s.weapon,
          category: s.category,
          primary: fill(t("vgl6.unit.dpr"), { v: formatNumber(s.damagePerRound, intlTag, 1) }),
          lines: [
            `${fill(t("vgl6.unit.kills"), { n: s.kills })} · ${t("vgl6.col.hits")} ${n(s.damageEvents)}`,
            ...w(s),
          ],
        }
      : { weapon: null, primary: null, lines: [] };
  const death = (d: DeathWeaponStats | null) =>
    d
      ? {
          weapon: d.weapon,
          category: d.category,
          primary: fill(t("vgl6.unit.deaths"), { n: d.deaths }),
          lines: [
            fill(t("vgl6.unit.hs"), { n: d.headshots }),
            ...(d.topMap
              ? [fill(t("vgl6.deaths.topMap"), { map: mapDisplayName(d.topMap.map) })]
              : []),
          ],
        }
      : { weapon: null, primary: null, lines: [] };
  const topDeathCats = new Map<string, number>();
  for (const d of r.deathsBy)
    if (d.category) topDeathCats.set(d.category, (topDeathCats.get(d.category) ?? 0) + d.deaths);
  const deathCatLines = [...topDeathCats.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([c, v]) => `${t(`vgl6.cat.${c}` as TranslationKey)}: ${n(v)}`);
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-arsenal-highlights>
      <HighlightCard
        id="mostUsed"
        label={t("vgl6.hl.mostUsed")}
        hint={t("vgl6.hl.mostUsedHint")}
        weapon={h.mostUsed?.weapon ?? null}
        category={h.mostUsed?.category}
        primary={h.mostUsed ? fill(t("vgl6.unit.shots"), { n: n(h.mostUsed.shots) }) : null}
        lines={
          h.mostUsed
            ? [
                ...w(h.mostUsed),
                fill(t("vgl6.unit.shotShare"), {
                  p: pct(r.totals.shots ? h.mostUsed.shots / r.totals.shots : null, intlTag),
                }),
              ]
            : []
        }
        empty={none}
      />
      <HighlightCard
        id="mostKills"
        label={t("vgl6.hl.mostKills")}
        weapon={h.mostKills?.weapon ?? null}
        category={h.mostKills?.category}
        primary={h.mostKills ? fill(t("vgl6.unit.kills"), { n: n(h.mostKills.kills) }) : null}
        lines={
          h.mostKills
            ? [
                `${fill(t("vgl6.unit.hs"), { n: h.mostKills.headshots })} · ${pct(h.mostKills.hsRate, intlTag)}`,
                fill(t("vgl6.unit.share"), { p: pct(h.mostKills.killShare, intlTag) }),
                fill(t("vgl6.unit.matches"), { n: h.mostKills.matches }),
              ]
            : []
        }
        empty={none}
      />
      <HighlightCard
        id="mostEfficient"
        label={t("vgl6.hl.mostEfficient")}
        {...eff(h.mostEfficient)}
        empty={r.weapons.length ? insufficient : none}
      />
      <HighlightCard
        id="pistolEfficient"
        label={t("vgl6.hl.pistolEfficient")}
        {...eff(h.pistolMostEfficient)}
        empty={r.weapons.some((x) => x.category === "pistol") ? insufficient : none}
      />
      <HighlightCard
        id="killedMe"
        tone="danger"
        label={t("vgl6.hl.killedMe")}
        {...death(h.killedMeMost)}
        empty={none}
      />
      <HighlightCard
        id="pistolKilledMe"
        tone="danger"
        label={t("vgl6.hl.pistolKilledMe")}
        {...death(h.pistolKilledMeMost)}
        empty={none}
      />
      <article
        className="flex min-h-40 flex-col rounded-xl border border-primary/30 bg-gradient-to-br from-primary/10 via-card to-card p-4"
        data-arsenal-highlight="totalKills"
      >
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
          {t("vgl6.hl.totalKills")}
        </p>
        <p className="mt-2 font-display text-4xl font-semibold tabular-nums text-primary">
          {n(r.totals.kills)}
        </p>
        <ul className="mt-auto space-y-0.5 pt-2 text-xs text-muted-foreground">
          {ARSENAL_CATEGORIES.map((c) => {
            const v = r.weapons.filter((x) => x.category === c).reduce((s, x) => s + x.kills, 0);
            return v ? (
              <li key={c}>
                {t(`vgl6.cat.${c}` as TranslationKey)}: {n(v)}
              </li>
            ) : null;
          })}
        </ul>
      </article>
      <article
        className="flex min-h-40 flex-col rounded-xl border border-destructive/30 bg-gradient-to-br from-destructive/10 via-card to-card p-4"
        data-arsenal-highlight="totalDeaths"
      >
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
          {t("vgl6.hl.totalDeaths")}
        </p>
        <p className="mt-2 font-display text-4xl font-semibold tabular-nums text-destructive">
          {n(r.totals.deaths)}
        </p>
        <ul className="mt-auto space-y-0.5 pt-2 text-xs text-muted-foreground">
          {deathCatLines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </article>
    </div>
  );
}

// ── ranking ───────────────────────────────────────────────────────────────────────────────────

export type ArsenalSort =
  "kills" | "headshots" | "damage" | "dph" | "dpr" | "shots" | "deathsBy" | "matches";
export const ARSENAL_SORTS: readonly ArsenalSort[] = [
  "kills",
  "headshots",
  "damage",
  "dph",
  "dpr",
  "shots",
  "deathsBy",
  "matches",
];
const SORT_VALUE: Record<ArsenalSort, (w: WeaponStats) => number> = {
  kills: (w) => w.kills,
  headshots: (w) => w.headshots,
  damage: (w) => w.damage,
  dph: (w) => w.damagePerHit ?? -1,
  dpr: (w) => (w.efficiency === "RANKED" ? (w.damagePerRound ?? -1) : -1),
  shots: (w) => w.shots,
  deathsBy: (w) => w.deathsBy,
  matches: (w) => w.matches,
};
export function sortWeapons(rows: readonly WeaponStats[], sort: ArsenalSort): WeaponStats[] {
  const v = SORT_VALUE[sort];
  return [...rows].sort(
    (a, b) => v(b) - v(a) || b.kills - a.kills || a.weapon.localeCompare(b.weapon),
  );
}

function WeaponRow({
  w,
  rank,
  max,
  sort,
}: {
  w: WeaponStats;
  rank: number;
  max: number;
  sort: ArsenalSort;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const name = useWeaponName();
  const [open, setOpen] = useState(false);
  const n = (v: number | null, d = 0) =>
    v === null ? NOT_AVAILABLE_MARK : formatNumber(v, intlTag, d);
  const bar = max > 0 ? Math.max(4, (SORT_VALUE[sort](w) / max) * 100) : 0;
  const stats: Array<[string, string]> = [
    [t("vgl6.col.kills"), n(w.kills)],
    [t("vgl6.col.hs"), `${n(w.headshots)} · ${pct(w.hsRate, intlTag)}`],
    [t("vgl6.col.damage"), n(w.damage)],
    [t("vgl6.col.hits"), n(w.damageEvents)],
    [t("vgl6.col.dph"), n(w.damagePerHit, 1)],
    [t("vgl6.col.dpr"), n(w.damagePerRound, 1)],
    [t("vgl6.col.shots"), n(w.shots)],
    [t("vgl6.col.matches"), `${n(w.matches)} · ${fill(t("vgl6.unit.rounds"), { n: w.rounds })}`],
    [t("vgl6.col.deathsBy"), n(w.deathsBy)],
    [t("vgl6.col.share"), pct(w.killShare, intlTag)],
  ];
  return (
    <li
      className="group relative overflow-hidden rounded-xl border border-border bg-background/55 transition-colors hover:border-primary/40"
      data-weapon-row={w.weapon}
      data-efficiency={w.efficiency}
    >
      <span
        aria-hidden
        className="vgl-grow absolute inset-y-0 left-0 -z-0 bg-gradient-to-r from-primary/12 to-transparent transition-all duration-500"
        style={{ width: `${bar}%` }}
      />
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="relative grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[2rem_8rem_minmax(0,1fr)_auto] sm:p-4"
      >
        <span className="hidden font-mono text-sm tabular-nums text-muted-foreground sm:block">
          #{rank}
        </span>
        <WeaponArt
          weapon={w.weapon}
          category={w.category}
          className="h-10 w-20 text-foreground/85 transition-colors group-hover:text-primary sm:h-12 sm:w-32"
        />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-display text-lg font-semibold uppercase leading-none">
              {name(w.weapon)}
            </span>
            <span className="rounded border border-border px-1.5 py-0.5 text-xs uppercase tracking-wider text-muted-foreground">
              {t(`vgl6.cat.${w.category}` as TranslationKey)}
            </span>
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wider",
                w.efficiency === "RANKED"
                  ? "bg-primary/15 text-primary"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {w.efficiency === "RANKED" ? t("vgl6.rank.ranked") : t("vgl6.rank.insufficient")}
            </span>
          </span>
          <span className="mt-1 block font-mono text-xs tabular-nums text-muted-foreground">
            {fill(t("vgl6.unit.kills"), { n: w.kills })} ·{" "}
            {fill(t("vgl6.unit.hs"), { n: w.headshots })} · {t("vgl6.col.dpr")}{" "}
            {n(w.damagePerRound, 1)}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      {open ? (
        <div className="relative border-t border-border p-3 sm:p-4" data-weapon-details>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {stats.map(([l, v]) => (
              <div key={l} className="rounded-md border border-border bg-card/60 px-2.5 py-2">
                <dt className="text-xs text-muted-foreground">{l}</dt>
                <dd className="font-mono text-sm tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <ul className="mt-3 grid gap-1.5 text-sm sm:grid-cols-2">
            {w.bestMatch ? (
              <li>
                <span className="text-muted-foreground">{t("vgl6.rank.bestMatch")}: </span>
                <Link
                  to="/matches/$matchId"
                  params={{ matchId: w.bestMatch.matchId }}
                  search={{ tab: "weapons" }}
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  {fill(t("vgl6.unit.kills"), { n: w.bestMatch.kills })} ·{" "}
                  {mapDisplayName(w.bestMatch.map)} · {formatDate(w.bestMatch.playedAt, intlTag)}
                </Link>
              </li>
            ) : null}
            {w.topMap ? (
              <li>
                <span className="text-muted-foreground">{t("vgl6.rank.topMap")}: </span>
                {mapDisplayName(w.topMap.map)} ({fill(t("vgl6.unit.kills"), { n: w.topMap.kills })})
              </li>
            ) : null}
            {w.longestKill !== null ? (
              <li>
                <span className="text-muted-foreground">{t("vgl6.rank.longest")}: </span>
                {fill(t("vgl6.feat.meters"), { v: n(w.longestKill, 1) })} ·{" "}
                <span className="text-muted-foreground">{t("vgl6.rank.avgDist")}: </span>
                {fill(t("vgl6.feat.meters"), { v: n(w.avgKillDistance, 1) })}
              </li>
            ) : null}
            {w.mostKillsInRound > 0 ? (
              <li>
                <span className="text-muted-foreground">{t("vgl6.rank.mostRound")}: </span>
                {n(w.mostKillsInRound)}
              </li>
            ) : null}
            <li className="sm:col-span-2">
              <span className="text-muted-foreground">{t("vgl6.col.trend")}: </span>
              {w.trend
                ? fill(t("vgl6.rank.trendText"), {
                    older: n(w.trend.older, 1),
                    recent: n(w.trend.recent, 1),
                  })
                : t("vgl6.rank.noTrend")}
            </li>
          </ul>
        </div>
      ) : null}
    </li>
  );
}

export function WeaponRanking({
  rows,
  id,
  icon,
  title,
  subtitle,
  empty,
  sort,
  onSort,
  extra,
  note = null,
  initialVisible,
}: {
  rows: WeaponStats[];
  id: string;
  icon: GameIconName;
  title: string;
  subtitle: string;
  empty: string;
  sort: ArsenalSort;
  onSort: (s: ArsenalSort) => void;
  extra?: ReactNode;
  /** Shown under the list (e.g. "top 5 of N pistols"). */
  note?: string | null;
  /** Show only the first N rows behind "See more" (ranking order and data unchanged). */
  initialVisible?: number | undefined;
}) {
  const t = useT();
  const sorted = sortWeapons(rows, sort);
  const max = Math.max(0, ...sorted.map((w) => SORT_VALUE[sort](w)));
  const more = useShowMore(sorted, initialVisible ?? sorted.length);
  return (
    <HudPanel
      id={id}
      icon={icon}
      title={title}
      subtitle={subtitle}
      actions={
        <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
          <span className="font-mono uppercase tracking-[0.12em]">{t("vgl6.rank.sort")}</span>
          <select
            className="h-9 min-w-0 rounded-md border border-border bg-background px-2 text-sm text-foreground"
            value={sort}
            onChange={(e) => onSort(e.target.value as ArsenalSort)}
            data-arsenal-sort={id}
          >
            {ARSENAL_SORTS.map((s) => (
              <option key={s} value={s}>
                {t(`vgl6.sort.${s}` as TranslationKey)}
              </option>
            ))}
          </select>
        </label>
      }
    >
      {extra}
      {sorted.length ? (
        <>
          <ol className="space-y-2" data-arsenal-ranking={id} id={`arsenal-list-${id}`}>
            {more.visible.map((w, i) => (
              <WeaponRow key={w.weapon} w={w} rank={i + 1} max={max} sort={sort} />
            ))}
          </ol>
          <ShowMoreButton
            hidden={more.hidden}
            expanded={more.expanded}
            onToggle={more.toggle}
            controls={`arsenal-list-${id}`}
            id={`arsenal-${id}`}
          />
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
      {note ? (
        <p className="mt-3 text-xs text-muted-foreground" data-ranking-note={id}>
          {note}
        </p>
      ) : null}
    </HudPanel>
  );
}

export function PistolHighlights({ r }: { r: ArsenalReport }) {
  const t = useT();
  const { intlTag } = useI18n();
  const name = useWeaponName();
  const h = r.highlights;
  const n = (v: number | null, d = 0) => formatNumber(v, intlTag, d);
  // Three separate indicators with separate meanings; the principal one is always "most kills".
  const items: Array<{ key: string; label: string; weapon: string | null; value: string }> = [
    {
      key: "main",
      label: t("vgl6.pub.pistolMain"),
      weapon: h.pistolMain?.weapon ?? null,
      value: h.pistolMain
        ? fill(t("vgl6.unit.kills"), { n: n(h.pistolMain.kills) })
        : t("vgl6f.pistols.noKills"),
    },
    {
      key: "used",
      label: t("vgl6f.pistols.mostUsed"),
      weapon: h.pistolMostUsed?.weapon ?? null,
      value: h.pistolMostUsed
        ? fill(t("vgl6.unit.shots"), { n: n(h.pistolMostUsed.shots) })
        : t("vgl6f.pistols.noShots"),
    },
    {
      key: "efficient",
      label: t("vgl6.pub.pistolEfficient"),
      weapon: h.pistolMostEfficient?.weapon ?? null,
      value: h.pistolMostEfficient
        ? fill(t("vgl6.unit.dpr"), { v: n(h.pistolMostEfficient.damagePerRound, 1) })
        : t("vgl6f.pistols.insufficient"),
    },
    {
      key: "killedMe",
      label: t("vgl6.pistols.killedMe"),
      weapon: h.pistolKilledMeMost?.weapon ?? null,
      value: h.pistolKilledMeMost
        ? fill(t("vgl6f.unit.deaths"), { n: n(h.pistolKilledMeMost.deaths) })
        : "",
    },
  ];
  return (
    <ul className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4" data-pistol-highlights>
      {items.map((it) => (
        <li
          key={it.key}
          className="flex items-center gap-3 rounded-lg border border-border bg-card/60 p-3"
          data-pistol-highlight={it.key}
        >
          <WeaponArt
            weapon={it.weapon}
            category="pistol"
            className="h-8 w-12 shrink-0 text-primary"
          />
          <span className="min-w-0">
            <span className="block text-xs uppercase tracking-wider text-muted-foreground">
              {it.label}
            </span>
            <span className="block truncate font-display text-sm font-semibold uppercase">
              {it.weapon ? name(it.weapon) : NOT_AVAILABLE_MARK}
            </span>
            {it.value ? (
              <span className="block truncate font-mono text-xs text-muted-foreground">
                {it.value}
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

// ── deaths ────────────────────────────────────────────────────────────────────────────────────

export function DeathsSection({ r, showLink = true }: { r: ArsenalReport; showLink?: boolean }) {
  const t = useT();
  const { intlTag } = useI18n();
  const name = useWeaponName();
  const [pistolsOnly, setPistolsOnly] = useState(false);
  const rows = r.deathsBy.filter((d) => !pistolsOnly || d.category === "pistol");
  const max = Math.max(0, ...rows.map((d) => d.deaths));
  const o = r.totals;
  return (
    <HudPanel
      id="deaths"
      icon="skull"
      title={t("vgl6.deaths.title")}
      subtitle={t("vgl6.deaths.subtitle")}
      className="border-destructive/25"
      actions={
        <div role="group" className="flex gap-1">
          {[false, true].map((p) => (
            <button
              key={String(p)}
              type="button"
              aria-pressed={pistolsOnly === p}
              onClick={() => setPistolsOnly(p)}
              className={cn(
                "min-h-9 rounded-md border px-3 text-xs font-medium",
                pistolsOnly === p
                  ? "border-destructive/50 bg-destructive/15 text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {p ? t("vgl6.cat.pistol") : t("vgl6.cat.all")}
            </button>
          ))}
        </div>
      }
    >
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div>
          {rows.length ? (
            <ol className="space-y-2" data-deaths-ranking>
              {rows.map((d, i) => (
                <li
                  key={d.weapon}
                  className="relative overflow-hidden rounded-lg border border-border bg-background/55 p-3"
                  data-death-weapon={d.weapon}
                >
                  <span
                    aria-hidden
                    className="vgl-grow absolute inset-y-0 left-0 bg-gradient-to-r from-destructive/15 to-transparent"
                    style={{ width: `${max ? (d.deaths / max) * 100 : 0}%` }}
                  />
                  <div className="relative flex flex-wrap items-center gap-3">
                    <span className="font-mono text-xs text-muted-foreground">#{i + 1}</span>
                    <WeaponArt
                      weapon={d.weapon}
                      category={d.category}
                      className="h-8 w-20 text-destructive/80"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-display font-semibold uppercase">
                        {name(d.weapon)}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {d.topMap
                          ? fill(t("vgl6.deaths.topMap"), { map: mapDisplayName(d.topMap.map) })
                          : null}
                        {d.topMap ? " · " : ""}
                        {fill(t("vgl6.deaths.side"), { ct: d.bySide.CT, t: d.bySide.T })}
                      </span>
                    </span>
                    <span className="text-right font-mono text-sm tabular-nums">
                      <span className="block font-semibold text-destructive">
                        {fill(t("vgl6.unit.deaths"), { n: formatNumber(d.deaths, intlTag, 0) })}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {fill(t("vgl6.unit.hs"), { n: d.headshots })}
                      </span>
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">{t("vgl6.deaths.empty")}</p>
          )}
          <p className="mt-3 text-xs text-muted-foreground" data-deaths-excluded>
            {fill(t("vgl6.deaths.other"), {
              suicides: o.suicides,
              world: o.worldDeaths,
              team: o.teamKilled,
              unknown: o.deathsUnidentifiedWeapon,
            })}
          </p>
        </div>
        <div>
          <Label>{t("vgl6.deaths.opponents")}</Label>
          {r.opponents.length ? (
            <ol className="space-y-1.5" data-opponents>
              {r.opponents.slice(0, 6).map((p, i) => (
                <li
                  key={p.name}
                  className="flex items-center gap-3 rounded-md border border-border bg-card/60 px-3 py-2 text-sm"
                >
                  <span className="font-mono text-xs text-muted-foreground">#{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {fill(t("vgl6.deaths.opponentLine"), {
                      n: p.deaths,
                      weapon: name(p.topWeapon),
                    })}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">{t("vgl6.hl.none")}</p>
          )}
          {showLink ? (
            <Link
              to="/deaths"
              className="mt-3 inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-primary underline-offset-4 hover:underline"
            >
              <Crosshair className="size-3.5" aria-hidden />
              {t("vgl6.deaths.link")}
            </Link>
          ) : null}
        </div>
      </div>
    </HudPanel>
  );
}

// ── feats ─────────────────────────────────────────────────────────────────────────────────────

const FEAT_ICON: Record<ArsenalFeat["key"], GameIconName> = {
  mostKillsMatch: "kill",
  mostKillsRound: "clutch",
  mostHeadshotsMatch: "headshot",
  longestKill: "sniper",
  mostDamageMatch: "fire",
  bestKillStreak: "trend",
  mostMultiKillsMatch: "opening",
};

export function featValue(f: ArsenalFeat, t: (k: TranslationKey) => string, intl: string) {
  return f.key === "longestKill"
    ? fill(t("vgl6.feat.meters"), { v: formatNumber(f.value, intl, 1) })
    : formatNumber(f.value, intl, 0);
}

export function FeatCard({
  f,
  compact = false,
  eyebrow,
}: {
  f: ArsenalFeat;
  compact?: boolean;
  /** VGLX: the card's own title inside it (Dashboard strip), like the other Arsenal tiles. */
  eyebrow?: string | undefined;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const name = useWeaponName();
  const ctx = [
    f.map ? mapDisplayName(f.map) : null,
    f.playedAt ? formatDate(f.playedAt, intlTag) : null,
    f.round !== null ? fill(t("vgl6.feat.round"), { n: f.round }) : null,
    f.weapon ? name(f.weapon) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const body = (
    <>
      {eyebrow ? (
        <span
          className="mb-1 block font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground"
          data-feat-eyebrow
        >
          {eyebrow}
        </span>
      ) : null}
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        <GameIcon name={FEAT_ICON[f.key]} className="size-4 text-primary" />
        {t(`vgl6.feat.${f.key}` as TranslationKey)}
      </span>
      <span
        className={cn("font-display font-semibold tabular-nums", compact ? "text-3xl" : "text-4xl")}
      >
        {featValue(f, t as (k: TranslationKey) => string, intlTag)}
      </span>
      <span className="text-xs text-muted-foreground">{ctx}</span>
      {f.map ? (
        <MapEmblem
          map={f.map}
          className="pointer-events-none absolute -bottom-3 -right-3 size-20 opacity-15"
        />
      ) : null}
    </>
  );
  const cls = cn(
    "vgl-lift relative flex min-h-32 flex-col gap-1.5 overflow-hidden rounded-xl border border-border bg-background/55 p-4",
    eyebrow &&
      "h-full min-h-36 border-primary/30 bg-gradient-to-br from-primary/10 via-card to-card",
  );
  return f.matchId ? (
    <Link
      to="/matches/$matchId"
      params={{ matchId: f.matchId }}
      search={f.round !== null ? { tab: "rounds" } : { tab: "weapons" }}
      className={cn(
        cls,
        "hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      )}
      data-feat={f.key}
    >
      {body}
    </Link>
  ) : (
    <div className={cls} data-feat={f.key}>
      {body}
    </div>
  );
}

export function FeatsSection({ r }: { r: ArsenalReport }) {
  const t = useT();
  return (
    <HudPanel
      id="feats"
      icon="trend"
      title={t("vgl6.feats.title")}
      subtitle={t("vgl6.feats.subtitle")}
    >
      {r.feats.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-feats>
          {r.feats.map((f) => (
            <FeatCard key={f.key} f={f} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("vgl6.feat.empty")}</p>
      )}
    </HudPanel>
  );
}

// ── more statistics ───────────────────────────────────────────────────────────────────────────

function BarList({
  rows,
  tone = "primary",
}: {
  rows: Array<{ label: string; value: number; text: string }>;
  tone?: "primary" | "muted";
}) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li
          key={r.label}
          className="grid grid-cols-[7rem_minmax(0,1fr)_auto] items-center gap-2 text-sm"
        >
          <span className="truncate text-muted-foreground">{r.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-muted">
            <span
              className={cn(
                "block h-full rounded-full",
                tone === "primary" ? "bg-primary" : "bg-foreground/40",
              )}
              style={{ width: `${max ? (r.value / max) * 100 : 0}%` }}
            />
          </span>
          <span className="font-mono text-xs tabular-nums">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function AdvancedSection({
  r,
  showLinks = true,
}: {
  r: ArsenalReport;
  showLinks?: boolean;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const n = (v: number | null, d = 0) =>
    v === null ? NOT_AVAILABLE_MARK : formatNumber(v, intlTag, d);
  const a = r.aim;
  const c = r.combat;
  const hg = (g: string) => t(`vgl6.hg.${g}` as TranslationKey);
  const special: Array<[string, { value: number; covered: number }]> = [
    [t("vgl6.sp.wallbang"), a.wallbang],
    [t("vgl6.sp.noscope"), a.noscope],
    [t("vgl6.sp.thruSmoke"), a.thruSmoke],
    [t("vgl6.sp.inAir"), a.inAir],
  ];
  return (
    <HudPanel
      id="advanced"
      icon="target"
      title={t("vgl6.adv.title")}
      subtitle={t("vgl6.adv.subtitle")}
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-5">
          <div>
            <Label>{t("vgl6.adv.aim")}</Label>
            <p className="mb-3 text-sm">
              <span className="font-display text-2xl font-semibold tabular-nums">
                {n(a.headshots)}
              </span>{" "}
              <span className="text-muted-foreground">
                {t("vgl6.adv.headshots")} · {pct(a.kills ? a.headshots / a.kills : null, intlTag)}
              </span>
            </p>
            <p className="mb-1.5 text-xs uppercase tracking-wider text-muted-foreground">
              {t("vgl6.adv.hitgroupKills")}
            </p>
            {a.hitgroups.length ? (
              <BarList
                rows={a.hitgroups.map((h) => ({
                  label: hg(h.group),
                  value: h.kills,
                  text: n(h.kills),
                }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">{NOT_AVAILABLE_MARK}</p>
            )}
            <p className="mt-1.5 text-xs text-muted-foreground" data-hitgroup-coverage>
              {fill(t("vgl6.adv.coverage"), { n: a.hitgroupCoverage, total: a.kills })}
            </p>
          </div>
          <div>
            <p className="mb-1.5 text-xs uppercase tracking-wider text-muted-foreground">
              {t("vgl6.adv.hitgroupDamage")}
            </p>
            {a.damageByHitgroup.length ? (
              <BarList
                tone="muted"
                rows={a.damageByHitgroup.map((h) => ({
                  label: hg(h.group),
                  value: h.damage,
                  text: n(h.damage),
                }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">{NOT_AVAILABLE_MARK}</p>
            )}
          </div>
          <div>
            <Label>{t("vgl6.adv.distance")}</Label>
            <dl className="mb-3 grid grid-cols-3 gap-2">
              {(
                [
                  [t("vgl6.adv.avg"), a.distance.avg],
                  [t("vgl6.adv.median"), a.distance.median],
                  [t("vgl6.adv.max"), a.distance.max],
                ] as const
              ).map(([l, v]) => (
                <div key={l} className="rounded-md border border-border bg-card/60 p-2.5">
                  <dt className="text-xs text-muted-foreground">{l}</dt>
                  <dd className="font-mono text-sm tabular-nums">
                    {v === null ? NOT_AVAILABLE_MARK : fill(t("vgl6.feat.meters"), { v: n(v, 1) })}
                  </dd>
                </div>
              ))}
            </dl>
            <BarList
              rows={a.distanceBands.map((b) => ({
                label: t(`vgl6.band.${b.band}` as TranslationKey),
                value: b.kills,
                text: fill(t("vgl6.band.line"), { k: b.kills, d: b.deaths }),
              }))}
            />
          </div>
        </div>
        <div className="space-y-5">
          <div>
            <Label>{t("vgl6.adv.special")}</Label>
            <ul className="grid grid-cols-2 gap-2">
              {special.map(([label, s]) => (
                <li
                  key={label}
                  className="rounded-md border border-border bg-card/60 p-3"
                  data-special-kill
                >
                  <span className="block text-xs text-muted-foreground">{label}</span>
                  <span className="font-display text-2xl font-semibold tabular-nums">
                    {s.covered ? n(s.value) : NOT_AVAILABLE_MARK}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {fill(t("vgl6.sp.covered"), { n: s.covered })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <Label>{t("vgl6.adv.combat")}</Label>
            <p className="mb-1.5 text-xs uppercase tracking-wider text-muted-foreground">
              {t("vgl6.adv.multi")}
            </p>
            <ul className="mb-3 grid grid-cols-4 gap-2" data-multikills>
              {(["k2", "k3", "k4", "k5"] as const).map((k) => (
                <li
                  key={k}
                  className="rounded-md border border-border bg-card/60 p-2.5 text-center"
                >
                  <span className="block font-mono text-xs text-muted-foreground">
                    {k === "k5" ? "ACE" : `${k.slice(1)}K`}
                  </span>
                  <span className="font-display text-xl font-semibold tabular-nums">
                    {n(c.multiKills[k])}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="mb-3 grid grid-cols-2 gap-2">
              <div className="rounded-md border border-border bg-card/60 p-2.5">
                <dt className="text-xs text-muted-foreground">{t("vgl6.adv.roundsWithKill")}</dt>
                <dd className="font-mono text-sm tabular-nums">{n(c.roundsWithKill)}</dd>
              </div>
              <div className="rounded-md border border-border bg-card/60 p-2.5">
                <dt className="text-xs text-muted-foreground">{t("vgl6.adv.roundsWithoutKill")}</dt>
                <dd className="font-mono text-sm tabular-nums">{n(c.roundsWithoutKill)}</dd>
              </div>
            </dl>
            <p className="mb-1.5 text-xs uppercase tracking-wider text-muted-foreground">
              {t("vgl6.adv.bySide")}
            </p>
            <BarList
              rows={[
                { label: "CT", value: c.killsBySide.CT, text: n(c.killsBySide.CT) },
                { label: "TR", value: c.killsBySide.T, text: n(c.killsBySide.T) },
              ]}
            />
          </div>
          {c.killsByMap.length > 1 ? (
            <div>
              <p className="mb-1.5 text-xs uppercase tracking-wider text-muted-foreground">
                {t("vgl6.adv.byMap")}
              </p>
              <BarList
                rows={c.killsByMap.map((m) => ({
                  label: mapDisplayName(m.map),
                  value: m.kills,
                  text: fill(t("vgl6.band.line"), { k: m.kills, d: m.deaths }),
                }))}
              />
            </div>
          ) : null}
          {showLinks ? (
            <div>
              <p className="mb-1.5 text-xs uppercase tracking-wider text-muted-foreground">
                {t("vgl6.adv.more")}
              </p>
              <ul className="space-y-1 text-sm">
                {(
                  [
                    ["/duels", "vgl6.adv.moreDuels"],
                    ["/rounds", "vgl6.adv.moreRounds"],
                    ["/utility", "vgl6.adv.moreUtility"],
                  ] as const
                ).map(([to, key]) => (
                  <li key={to}>
                    <Link
                      to={to}
                      className="inline-flex min-h-9 items-center gap-1.5 text-primary underline-offset-4 hover:underline"
                    >
                      <ExternalLink className="size-3.5" aria-hidden />
                      {t(key)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </HudPanel>
  );
}

export function MethodNote() {
  const t = useT();
  const v = { events: EFFICIENCY_MIN_DAMAGE_EVENTS, rounds: EFFICIENCY_MIN_ROUNDS };
  return (
    <details
      className="group rounded-xl border border-border bg-card/60 px-4 py-3"
      data-arsenal-method
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <Info className="size-4 text-primary" aria-hidden />
        {t("vgl6.method.title")}
        <ChevronDown
          className="ml-auto size-4 transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="space-y-2 pb-1 pt-2 text-sm leading-relaxed text-muted-foreground">
        <p>{t("vgl6.method.body1")}</p>
        <p>{t("vgl6.method.body2")}</p>
        <p>{fill(t("vgl6.method.body3"), v)}</p>
      </div>
    </details>
  );
}

export function CoverageNotes({
  r,
  imported,
  capped,
}: {
  r: ArsenalReport;
  imported: number;
  capped: number;
}) {
  const t = useT();
  const notes = [
    imported > 0 ? fill(t("vgl6.cov.imported"), { n: imported }) : null,
    capped > 0 ? fill(t("vgl6.cov.capped"), { n: r.matches }) : null,
    r.totals.unresolvedHits > 0
      ? fill(t("vgl6.cov.unresolved"), { n: r.totals.unresolvedHits })
      : null,
  ].filter((x): x is string => !!x);
  if (!notes.length) return null;
  return (
    <ul
      className="space-y-1 rounded-lg border border-border bg-card/40 px-4 py-3 text-xs text-muted-foreground"
      data-arsenal-coverage
    >
      {notes.map((n) => (
        <li key={n} className="flex items-start gap-2">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {n}
        </li>
      ))}
    </ul>
  );
}
