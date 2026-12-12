/**
 * VGL 5.0 — public player profile page and side-by-side comparison. Renders only the
 * whitelisted `PublicProfile` view; a private or unknown id is one and the same state.
 */
import { ArrowLeft } from "lucide-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import fallbackSymbol from "@/assets/gamepro-symbol.png";
import { DnaRadarA, type RadarAxis } from "@/components/charts/DnaRadarA";
import { FaceitIcon, GamersClubMark, SteamIcon } from "@/components/brand/BrandIcons";
import { CountryFlag } from "@/components/common/CountryFlag";
import { GameIcon } from "@/components/common/GameIcon";
import { Cs2Mask, MapArt, MapEmblem } from "@/components/cs2/Cs2Art";
import { DIMENSION_ART } from "@/lib/cs2/assets";
import {
  isPlatformCode,
  isTeamRoleCode,
  platformLabelKey,
  roleLabelKey,
} from "@/lib/profile/taxonomy";
import { Brand } from "@/components/layout/Brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n, type TranslationKey } from "@/i18n";
import { mapDisplayName } from "@/lib/cs2/maps";
import { dnaLabelKey } from "@/lib/dna";
import { fill, formatDate, formatNumber, NOT_AVAILABLE_MARK } from "@/lib/format";
import type { DnaDimension } from "@/types";
import { getPublicProfile, type PublicProfileResult } from "@/lib/publicProfile.functions";
import {
  normalizePublicId,
  type CompareRow,
  type PublicProfile,
} from "@/lib/publicProfile/publicProfile";
import { cn } from "@/lib/utils";

import { LanguageSelector } from "@/components/common/LanguageSelector";

import { PublicDuel } from "./PublicDuel";
import { WeaponIdentityPanel } from "./WeaponIdentity";
import { ProfileTag as Tag } from "./ProfileTag";
import { ShareBar } from "./ShareBar";

export function usePublicProfile(publicId: string | null | undefined) {
  return useQuery<PublicProfileResult>({
    queryKey: ["public-profile", publicId ?? null],
    queryFn: () => getPublicProfile({ data: { publicId } }),
    enabled: Boolean(publicId),
    staleTime: 60_000,
    retry: false,
  });
}

function Panel({
  title,
  icon,
  children,
  className,
  ...rest
}: {
  title: string;
  icon?: Parameters<typeof GameIcon>[0]["name"];
  children: ReactNode;
  className?: string;
} & Record<`data-${string}`, unknown>) {
  return (
    <section
      className={cn(
        "surface-panel vgl-grid relative isolate overflow-hidden rounded-xl border border-border p-4 sm:p-5",
        className,
      )}
      aria-label={title}
      {...rest}
    >
      <h2 className="mb-4 flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
        {icon ? (
          <span className="flex size-6 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
            <GameIcon name={icon} className="size-3.5" />
          </span>
        ) : null}
        {title}
      </h2>
      {children}
    </section>
  );
}

function StateCard({ title, description }: { title: string; description: string }) {
  const { t } = useI18n();
  return (
    <div
      className="surface-panel vgl-grid mx-auto max-w-lg rounded-xl border border-border p-6 text-center"
      data-public-state
    >
      <h1 className="font-display text-2xl font-semibold uppercase">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      <Button asChild className="mt-5">
        <Link to="/register">{t("vgl5.pub.cta")}</Link>
      </Button>
    </div>
  );
}

const pct = (v: number | null, intl: string) =>
  v === null ? NOT_AVAILABLE_MARK : `${formatNumber(v, intl, 0)}%`;

export function formatCompareValue(key: CompareRow["key"], v: number | null, intl: string) {
  if (v === null) return NOT_AVAILABLE_MARK;
  switch (key) {
    case "score":
    case "adr":
      return formatNumber(v, intl, 0);
    case "kast":
    case "hsPercent":
      return pct(v, intl);
    case "winRate":
      return pct(v * 100, intl);
    default:
      return formatNumber(v, intl, 2);
  }
}

function topDimension(p: PublicProfile) {
  if (p.dna.state !== "READY") return null;
  const top = [...p.dna.dimensions]
    .filter((d): d is { dimension: string; value: number } => d.value !== null)
    .sort((a, b) => b.value - a.value)[0];
  return top && top.value >= 65 ? top : null;
}

const ACCOUNTS = [
  { id: "steam", label: "Steam", Mark: SteamIcon, color: "text-[#66c0f4]" },
  { id: "gamersclub", label: "Gamers Club", Mark: GamersClubMark, color: "" },
  { id: "faceit", label: "FACEIT", Mark: FaceitIcon, color: "text-[#ff5500]" },
] as const;

/**
 * UX 1.1 — Steam, Gamers Club and FACEIT marks: in colour when the player connected the account,
 * dimmed when not. Only three booleans come from the server (connectedAccounts.ts).
 */
function ConnectedAccounts({ connected }: { connected: PublicProfile["identity"]["connected"] }) {
  const { t } = useI18n();
  return (
    <Tag data-public-accounts>
      <span className="inline-flex items-center gap-2">
        {ACCOUNTS.map(({ id, label, Mark, color }) => {
          const on = connected?.[id] === true;
          const state = t(on ? "conacc.state.connected" : "conacc.state.notConnected");
          return (
            <span
              key={id}
              role="img"
              aria-label={`${label}: ${state}`}
              title={`${label}: ${state}`}
              className="inline-flex"
              data-public-account={id}
              data-connected={on ? "1" : "0"}
            >
              <Mark
                className={cn(
                  "size-4 shrink-0",
                  on ? color : "opacity-35 grayscale",
                  id === "gamersclub" && !on && "brightness-75",
                )}
              />
            </span>
          );
        })}
      </span>
    </Tag>
  );
}

/** VGL 5.1 (Frente 3): the player's identity over the art of their best map. */
function Hero({ p }: { p: PublicProfile }) {
  const { t } = useI18n();
  const name = p.identity.nickname ?? p.identity.publicId;
  const top = topDimension(p);
  const flag = p.identity.country;
  const platform = p.identity.platform;
  const role = p.identity.role;
  return (
    <header
      className="relative isolate overflow-hidden rounded-2xl border border-border"
      data-public-identity
    >
      <MapArt map={p.maps.best?.map ?? null} className="px-5 py-6 sm:px-8 sm:py-9">
        {top && DIMENSION_ART[top.dimension] ? (
          <Cs2Mask
            src={DIMENSION_ART[top.dimension]!}
            className="pointer-events-none absolute -right-6 bottom-0 -z-10 h-44 w-80 text-primary opacity-[0.07]"
          />
        ) : null}
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center">
            <div className="relative size-24 shrink-0 sm:size-28">
              <div className="size-full overflow-hidden rounded-2xl border-2 border-primary/60 bg-elevated shadow-[0_0_32px_-8px_var(--primary)]">
                <img
                  src={p.identity.avatarUrl ?? fallbackSymbol}
                  alt=""
                  className={cn(
                    "size-full",
                    p.identity.avatarUrl ? "object-cover" : "object-contain p-4 opacity-80",
                  )}
                  data-public-avatar={p.identity.avatarUrl ? "photo" : "default"}
                />
              </div>
              {flag ? (
                <span
                  aria-hidden
                  className="absolute -bottom-2 -right-2 flex rounded-md border border-border bg-background p-1"
                >
                  <CountryFlag code={flag} size="md" />
                </span>
              ) : null}
            </div>
            <div className="min-w-0">
              <p className="font-mono text-xs uppercase tracking-[0.22em] text-primary">
                {t("vgl51.pub.eyebrow")}
              </p>
              <h1 className="mt-1 break-words font-display text-4xl font-semibold uppercase leading-none tracking-wide sm:text-5xl">
                {name}
              </h1>
              <div className="mt-3 flex flex-wrap gap-1.5" data-public-tags>
                {/* UX 1.1: the flag stays on the photo; the chip shows the connected accounts. */}
                <ConnectedAccounts connected={p.identity.connected} />
                {platform ? (
                  <Tag tone="brand" data-public-platform={platform}>
                    <GameIcon name="crosshair" className="size-3" />
                    {isPlatformCode(platform) ? t(platformLabelKey(platform)) : platform}
                  </Tag>
                ) : null}
                {role ? <Tag>{isTeamRoleCode(role) ? t(roleLabelKey(role)) : role}</Tag> : null}
                {p.identity.team ? (
                  <Tag>{fill(t("vgl51.pub.team"), { team: p.identity.team })}</Tag>
                ) : null}
                {top ? (
                  <Tag tone="brand" data-public-specialty={top.dimension}>
                    <GameIcon name="dna" className="size-3" />
                    {fill(t("vgl51.pub.specialty"), {
                      dimension: t(dnaLabelKey(top.dimension as DnaDimension)),
                    })}
                  </Tag>
                ) : null}
                <Tag data-public-id>
                  <span className="font-mono">
                    {t("vgl5.pub.id")}: {p.identity.publicId}
                  </span>
                </Tag>
              </div>
            </div>
          </div>
          <ScoreBlock p={p} />
        </div>
      </MapArt>
    </header>
  );
}

function ScoreBlock({ p }: { p: PublicProfile }) {
  const { t, intlTag } = useI18n();
  const v = p.score.value;
  const filled = v === null ? 0 : Math.round((v / 100) * 20);
  return (
    <div
      className="w-full shrink-0 rounded-xl border border-primary/30 bg-background/70 p-4 backdrop-blur-sm lg:w-80"
      data-public-score-block
    >
      <p className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-[0.2em] text-primary">
        <GameIcon name="target" className="size-3.5" />
        {t("vgl5.pub.score")}
      </p>
      {v !== null ? (
        <p className="mt-2 flex items-baseline gap-2" data-public-score>
          <span className="font-display text-6xl font-semibold leading-none tabular-nums drop-shadow-[0_0_24px_color-mix(in_oklab,var(--primary)_35%,transparent)]">
            {formatNumber(v, intlTag, 0)}
          </span>
          <span className="font-mono text-muted-foreground">/100</span>
        </p>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground" data-public-score-empty>
          {t("vgl5.pub.insufficient")}
        </p>
      )}
      <div aria-hidden className="mt-3 flex h-2 gap-0.5">
        {Array.from({ length: 20 }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-full flex-1 -skew-x-12 rounded-[1px]",
              v === null ? "bg-muted/60" : i < filled ? "bg-primary" : "bg-muted",
            )}
          />
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {fill(t("vgl51.pub.scoreBasis"), {
          n: p.score.matches,
          c: formatNumber(p.score.coverage * 100, intlTag, 0),
        })}
        {p.score.confidence
          ? ` · ${t(`vgl5.score.conf.${p.score.confidence}` as TranslationKey)}`
          : ""}
      </p>
    </div>
  );
}

function StatStrip({ p }: { p: PublicProfile }) {
  const { t, intlTag } = useI18n();
  const cells: Array<[TranslationKey, string, Parameters<typeof GameIcon>[0]["name"]]> = [
    ["real.metric.matches", formatNumber(p.stats.matches, intlTag, 0), "rounds"],
    ["vgl5.pub.metric.rating", formatCompareValue("rating", p.stats.rating, intlTag), "trend"],
    ["vgl5.pub.metric.kd", formatCompareValue("kd", p.stats.kd, intlTag), "kill"],
    ["vgl5.pub.metric.adr", formatCompareValue("adr", p.stats.adr, intlTag), "fire"],
    ["vgl5.pub.metric.kast", formatCompareValue("kast", p.stats.kast, intlTag), "shield"],
    [
      "vgl5.pub.metric.hsPercent",
      formatCompareValue("hsPercent", p.stats.hsPercent, intlTag),
      "headshot",
    ],
    ["vgl5.pub.metric.winRate", formatCompareValue("winRate", p.stats.winRate, intlTag), "target"],
  ];
  return (
    <dl
      className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7"
      aria-label={t("vgl5.pub.stats")}
      data-public-stats
    >
      {cells.map(([k, v, icon]) => (
        <div
          key={k}
          className="surface-panel relative overflow-hidden rounded-lg border border-border px-3 py-2.5"
        >
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <GameIcon name={icon} className="size-3.5 text-primary/80" />
            {t(k)}
          </dt>
          <dd className="mt-1 font-display text-2xl font-semibold tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function DnaPanel({ p }: { p: PublicProfile }) {
  const { t } = useI18n();
  const ready = p.dna.state === "READY" && p.dna.dimensions.some((d) => d.value !== null);
  const axes: RadarAxis[] = p.dna.dimensions.map((d) => ({
    dimension: d.dimension as DnaDimension,
    value: d.value,
    status: d.value === null ? "NO_SAMPLE" : "MEASURED",
  }));
  const top = [...p.dna.dimensions]
    .filter((d): d is { dimension: string; value: number } => d.value !== null)
    .sort((a, b) => b.value - a.value)
    .slice(0, 3);
  return (
    <Panel title={t("vgl5.pub.dna")} icon="dna" data-public-dna-panel>
      {ready ? (
        <div
          className="grid items-center gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]"
          data-public-dna
        >
          <DnaRadarA axes={axes} selected={null} />
          <div>
            <p className="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-primary">
              {t("vgl51.pub.dnaTop")}
            </p>
            <ol className="space-y-2">
              {top.map((d, i) => (
                <li
                  key={d.dimension}
                  className="flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2"
                >
                  <span className="font-mono text-xs text-muted-foreground">#{i + 1}</span>
                  <span className="min-w-0 flex-1 break-words text-sm font-semibold uppercase tracking-wide">
                    {t(dnaLabelKey(d.dimension as DnaDimension))}
                  </span>
                  <span className="font-mono text-lg font-semibold tabular-nums text-primary">
                    {d.value}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("vgl5.pub.insufficient")}</p>
      )}
    </Panel>
  );
}

function BestMapPanel({ p }: { p: PublicProfile }) {
  const { t } = useI18n();
  const best = p.maps.best;
  return (
    <Panel
      title={t("vgl5.pub.bestMap")}
      icon="map"
      className="p-0 sm:p-0 [&>h2]:px-4 [&>h2]:pt-4 sm:[&>h2]:px-5 sm:[&>h2]:pt-5"
    >
      {best ? (
        <div data-public-best-map>
          <MapArt
            map={best.map}
            overlay="soft"
            className="mx-4 mb-4 rounded-lg border border-border p-4 sm:mx-5"
          >
            <div className="flex items-center gap-3">
              <MapEmblem map={best.map} className="size-14" />
              <div>
                <p className="font-display text-3xl font-semibold uppercase leading-none">
                  {mapDisplayName(best.map)}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {fill(t("bestMap.matches"), { n: best.matches })} ·{" "}
                  {t(`bestMap.confidence.${best.confidence}` as TranslationKey)}
                </p>
              </div>
            </div>
          </MapArt>
          {p.maps.ranked.length > 1 ? (
            <div className="px-4 pb-4 sm:px-5 sm:pb-5">
              <p className="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
                {t("vgl51.pub.mapsRanked")}
              </p>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {p.maps.ranked.slice(0, 6).map((m) => (
                  <li
                    key={m.map}
                    className="flex items-center gap-2 rounded-md border border-border bg-background/50 px-2 py-1.5 text-sm"
                  >
                    <MapEmblem map={m.map} className="size-6" />
                    <span className="min-w-0 flex-1 truncate">{mapDisplayName(m.map)}</span>
                    <span className="text-xs text-muted-foreground">
                      {t(`bestMap.short.${m.tier}` as TranslationKey)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="px-4 pb-4 text-sm text-muted-foreground sm:px-5">
          {t("vgl5.pub.insufficient")}
        </p>
      )}
    </Panel>
  );
}

function RecentPanel({ p }: { p: PublicProfile }) {
  const { t, intlTag } = useI18n();
  return (
    <Panel title={t("vgl5.pub.recent")} icon="rounds">
      {p.recent.length ? (
        <ul className="space-y-2" data-public-recent>
          {p.recent.map((m, i) => (
            <li
              key={`${m.playedAt}-${i}`}
              className={cn(
                "relative flex flex-wrap items-center gap-x-3 gap-y-1 overflow-hidden rounded-lg border border-border bg-background/50 py-2 pl-4 pr-3 text-sm",
              )}
              data-public-result={m.result ?? "unknown"}
            >
              <span
                aria-hidden
                className={cn(
                  "absolute inset-y-0 left-0 w-1",
                  m.result === "win"
                    ? "bg-success"
                    : m.result === "loss"
                      ? "bg-destructive"
                      : "bg-muted",
                )}
              />
              <MapEmblem map={m.map} className="size-7" />
              <span className="min-w-24 font-medium">{mapDisplayName(m.map)}</span>
              <span className="text-xs text-muted-foreground">
                {formatDate(m.playedAt, intlTag)}
              </span>
              {m.result ? (
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-xs font-semibold",
                    m.result === "win"
                      ? "bg-success/15 text-success"
                      : m.result === "loss"
                        ? "bg-destructive/15 text-destructive"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {t(`vgl5.pub.result.${m.result}` as TranslationKey)}
                </span>
              ) : null}
              <span className="ml-auto font-mono text-xs tabular-nums text-muted-foreground">
                {m.kills ?? NOT_AVAILABLE_MARK}/{m.deaths ?? NOT_AVAILABLE_MARK} · ADR{" "}
                {formatNumber(m.adr, intlTag, 0)} · {formatNumber(m.rating, intlTag, 2)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("vgl5.pub.noMatches")}</p>
      )}
    </Panel>
  );
}

/**
 * VGL 5.3 (3): "Forma recente" — fills the slot beside "Últimas partidas" on the normal public
 * profile: results of the last matches, rounds analysed and the average of the last matches'
 * K/D, ADR and rating (only values present in the public DTO; missing → "—").
 */
function avg(values: Array<number | null>): number | null {
  const v = values.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

function FormPanel({ p }: { p: PublicProfile }) {
  const { t, intlTag } = useI18n();
  const r = p.recent;
  const wins = r.filter((m) => m.result === "win").length;
  const losses = r.filter((m) => m.result === "loss").length;
  const kd = avg(
    r.map((m) =>
      m.kills !== null && m.deaths !== null && m.deaths > 0 ? m.kills / m.deaths : null,
    ),
  );
  const adr = avg(r.map((m) => m.adr));
  const rating = avg(r.map((m) => m.rating));
  const cells: Array<[string, string]> = [
    [t("vgl53.pub.form.rounds"), formatNumber(p.stats.rounds, intlTag, 0)],
    [t("vgl53.pub.form.kd"), formatNumber(kd, intlTag, 2)],
    [t("vgl53.pub.form.adr"), formatNumber(adr, intlTag, 0)],
    [t("vgl53.pub.form.rating"), formatNumber(rating, intlTag, 2)],
  ];
  return (
    <Panel title={t("vgl53.pub.form.title")} icon="trend">
      <div className="space-y-5" data-public-form>
        <div>
          <p className="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            {fill(t("vgl53.pub.form.lastRating"), { n: r.length })}
          </p>
          {r.length ? (
            // Each recent match: result letter when the demo decided it (W/L/D color), and its
            // rating as a bar (lime at ≥ 1.00). Matches without a result still show their rating.
            <div className="flex items-end gap-1.5" data-form-bars>
              {r.map((m, i) => {
                const h = m.rating === null ? 0 : Math.max(8, Math.min(100, (m.rating / 2) * 100));
                return (
                  <div
                    key={`${m.playedAt}-${i}`}
                    className="flex min-w-0 flex-1 flex-col items-center gap-1"
                    title={`${mapDisplayName(m.map)} · ${formatNumber(m.rating, intlTag, 2)}`}
                    data-form-result={m.result ?? "unknown"}
                    data-form-derived={m.resultDerived ? "" : undefined}
                  >
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {formatNumber(m.rating, intlTag, 2)}
                    </span>
                    <div className="flex h-16 w-full items-end overflow-hidden rounded-md bg-muted/40">
                      <span
                        className={cn(
                          "w-full rounded-md transition-all",
                          m.rating !== null && m.rating >= 1
                            ? "bg-primary shadow-[0_0_10px_-2px_var(--primary)]"
                            : "bg-foreground/35",
                        )}
                        style={{ height: `${h}%` }}
                      />
                    </div>
                    <span
                      title={m.resultDerived ? t("mr.origin.derivedTip") : undefined}
                      className={cn(
                        "inline-flex size-6 items-center justify-center rounded font-mono text-xs font-semibold",
                        m.result === "win"
                          ? "bg-success/15 text-success"
                          : m.result === "loss"
                            ? "bg-destructive/15 text-destructive"
                            : "bg-muted text-muted-foreground",
                      )}
                    >
                      {m.result ? (
                        <>
                          {t(`vgl53.pub.form.short.${m.result}` as TranslationKey)}
                          {m.resultDerived ? (
                            <span className="sr-only"> ({t("mr.origin.derived")})</span>
                          ) : null}
                        </>
                      ) : (
                        <MapEmblem map={m.map} className="size-5" />
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t("vgl5.pub.noMatches")}</p>
          )}
          {wins + losses > 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">
              {fill(t("vgl53.pub.form.record"), { w: wins, l: losses })}
            </p>
          ) : null}
        </div>
        <dl className="grid grid-cols-2 gap-2">
          {cells.map(([label, value]) => (
            <div key={label} className="rounded-lg border border-border bg-background/50 p-3">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted-foreground">{t("vgl53.pub.form.note")}</p>
      </div>
    </Panel>
  );
}

/** VGL 5.3 (2): leaves the duel and goes back to the player's normal public profile. */
function BackPanel({ self }: { self: PublicProfile }) {
  const { t } = useI18n();
  return (
    <Panel title={t("vgl53.pub.back.title")} icon="rounds">
      <div className="flex h-full flex-col items-start gap-4" data-public-duel-back>
        <p className="text-sm text-muted-foreground">
          {fill(t("vgl53.pub.back.hint"), {
            name: self.identity.nickname ?? self.identity.publicId,
          })}
        </p>
        <Button asChild size="lg">
          <Link to="/p/$publicId" params={{ publicId: self.identity.publicId }} search={{}}>
            <ArrowLeft className="size-4" aria-hidden />
            {t("vgl53.pub.back.button")}
          </Link>
        </Button>
      </div>
    </Panel>
  );
}

function CompareForm({ selfId, vs }: { selfId: string; vs: string | undefined }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [value, setValue] = useState(vs ?? "");
  const [error, setError] = useState<TranslationKey | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const id = normalizePublicId(value);
    if (!id) return setError("vgl5.pub.invalid.description");
    if (id === selfId) return setError("vgl5.pub.compare.same");
    setError(null);
    void navigate({ to: "/p/$publicId", params: { publicId: selfId }, search: { vs: id } });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row" data-public-compare-form>
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={t("vgl5.pub.compare.placeholder")}
        aria-label={t("vgl5.pub.compare.placeholder")}
        maxLength={12}
        autoComplete="off"
        className="sm:max-w-xs"
      />
      <Button type="submit">{t("vgl5.pub.compare.submit")}</Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive sm:self-center">
          {t(error)}
        </p>
      ) : null}
    </form>
  );
}

function ComparePanel({ self, vs }: { self: PublicProfile; vs: string | undefined }) {
  const { t } = useI18n();
  const other = usePublicProfile(vs);
  return (
    <Panel title={t("vgl5.pub.compare.title")} icon="opening">
      <CompareForm selfId={self.identity.publicId} vs={vs} />
      {vs ? (
        <div className="mt-4">
          {other.isPending ? (
            <p className="text-sm text-muted-foreground">{t("vgl5.pub.loading")}</p>
          ) : other.isError ? (
            <p className="text-sm text-destructive">{t("vgl5.pub.error")}</p>
          ) : other.data?.state === "OK" ? (
            <a
              href="#duel-title"
              className="text-sm font-medium text-primary underline-offset-4 hover:underline"
              data-public-compare-duel-link
            >
              {fill(t("vgl52.duel.title"), {
                a: self.identity.nickname ?? self.identity.publicId,
                b: other.data.profile.identity.nickname ?? other.data.profile.identity.publicId,
              })}
            </a>
          ) : (
            <p className="text-sm text-muted-foreground" data-public-compare-missing>
              {t(
                other.data?.state === "INVALID_ID"
                  ? "vgl5.pub.invalid.description"
                  : "vgl5.pub.compare.notFound",
              )}
            </p>
          )}
        </div>
      ) : null}
    </Panel>
  );
}

export function PublicProfilePage({ publicId, vs }: { publicId: string; vs?: string | undefined }) {
  const { t } = useI18n();
  const q = usePublicProfile(publicId);
  // VGL 5.2 (17): with a valid second profile the page opens on the 1v1 duel screen.
  const other = usePublicProfile(vs);
  const rival = other.data?.state === "OK" ? other.data.profile : null;
  // Mission 2: an old XXXXX-XXXXX link resolved to a profile → move the address to its new id.
  const navigate = useNavigate();
  const resolvedSelf = q.data?.state === "OK" ? q.data.profile.identity.publicId : null;
  const resolvedRival = rival?.identity.publicId ?? null;
  useEffect(() => {
    const selfMoved = resolvedSelf && resolvedSelf !== publicId;
    const rivalMoved = vs && resolvedRival && resolvedRival !== vs;
    if (!selfMoved && !rivalMoved) return;
    void navigate({
      to: "/p/$publicId",
      params: { publicId: resolvedSelf ?? publicId },
      search: vs ? { vs: resolvedRival ?? vs } : {},
      replace: true,
    });
  }, [resolvedSelf, resolvedRival, publicId, vs, navigate]);
  let body: ReactNode;
  if (q.isPending)
    body = <p className="text-center text-sm text-muted-foreground">{t("vgl5.pub.loading")}</p>;
  else if (q.isError)
    body = <StateCard title={t("vgl5.pub.notFound.title")} description={t("vgl5.pub.error")} />;
  else if (q.data.state === "INVALID_ID")
    body = (
      <StateCard
        title={t("vgl5.pub.invalid.title")}
        description={t("vgl5.pub.invalid.description")}
      />
    );
  else if (q.data.state === "NOT_FOUND")
    body = (
      <StateCard
        title={t("vgl5.pub.notFound.title")}
        description={t("vgl5.pub.notFound.description")}
      />
    );
  else if (q.data.state === "OK") {
    const p = q.data.profile;
    if (vs && (rival || other.isPending)) {
      // VGL 5.3 (2): during a duel only the duel is shown; then "back" + compare side by side.
      body = (
        <div className="space-y-5 sm:space-y-6" data-public-profile data-public-duel-mode>
          {rival ? (
            <PublicDuel a={p} b={rival} />
          ) : (
            <p className="text-center text-sm text-muted-foreground">{t("vgl5.pub.loading")}</p>
          )}
          <div className="grid gap-5 lg:grid-cols-2">
            <BackPanel self={p} />
            <ComparePanel self={p} vs={vs} />
          </div>
          <p className="text-xs text-muted-foreground">{t("vgl5.pub.footer")}</p>
        </div>
      );
    } else
      body = (
        <div className="space-y-5 sm:space-y-6" data-public-profile>
          <Hero p={p} />
          <ShareBar
            publicId={p.identity.publicId}
            name={p.identity.nickname ?? p.identity.publicId}
          />
          <StatStrip p={p} />
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <DnaPanel p={p} />
            <BestMapPanel p={p} />
          </div>
          <WeaponIdentityPanel p={p} />
          <div className="grid gap-5 lg:grid-cols-2">
            <RecentPanel p={p} />
            <FormPanel p={p} />
          </div>
          {/* VGL 5.3 (3): the compare form is the last card, full width. */}
          <ComparePanel self={p} vs={vs} />
          <p className="text-xs text-muted-foreground">{t("vgl5.pub.footer")}</p>
        </div>
      );
  }
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        <div className="mb-8 flex items-center justify-between gap-3">
          {/* Brand is itself a link: wrapping it in another <a> broke hydration (React #418). */}
          <Brand to="/" />
          {/* VGL 5.3 (4): visitors pick the language of the public profile. */}
          <div className="flex items-center gap-2">
            <LanguageSelector compact className="shrink-0" />
            <Button asChild variant="outline" size="sm">
              <Link to="/register">{t("vgl5.pub.cta")}</Link>
            </Button>
          </div>
        </div>
        {body}
      </div>
    </div>
  );
}
