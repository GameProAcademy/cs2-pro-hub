/**
 * VGL 2.0 continuation — competitive identity hero on the profile. Shows only what the player
 * saved (name, nickname, team, level, platform, roles) and plain counts of the analysed matches
 * already listed for them. The "most played map" appears only when one map strictly leads the
 * count; a tie names no map. No e-mail, no SteamID, no score, no rank.
 */
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BadgeCheck, Star } from "lucide-react";

import { CountryFlag } from "@/components/common/CountryFlag";
import { GameIcon } from "@/components/common/GameIcon";
import { UserAvatar } from "@/components/common/UserAvatar";
import { MapArt, MapEmblem } from "@/components/cs2/Cs2Art";
import { mapPool } from "@/components/real/MapPool";
import { useT } from "@/i18n";
import { mapDisplayName } from "@/lib/cs2/maps";
import { fill } from "@/lib/format";

export function leadingMap(
  rows: ReadonlyArray<{ map: string | null }>,
): { map: string; matches: number } | null {
  const { entries } = mapPool(rows);
  const [first, second] = entries;
  if (!first) return null;
  if (second && second.matches === first.matches) return null;
  return first;
}

/** Local art used when the player has no map yet (`public/cs2/maps`). */
const HERO_FALLBACK_MAPS = [
  "de_mirage",
  "de_ancient",
  "de_anubis",
  "de_dust2",
  "de_inferno",
  "de_nuke",
  "de_overpass",
  "de_train",
] as const;

/**
 * Background without map data: varies between players but is the same on every visit of one player
 * (no flicker, no hydration mismatch). Decoration only: it is never named as a best map.
 */
export function heroFallbackMap(seed: string | null | undefined): string {
  let hash = 0;
  for (const ch of seed ?? "") hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return HERO_FALLBACK_MAPS[hash % HERO_FALLBACK_MAPS.length] ?? "de_mirage";
}

export function ProfileHero({
  avatarSource,
  displayName,
  nickname,
  team,
  level,
  platform,
  roles,
  primaryRole = null,
  verified = false,
  country = null,
  seed,
  matches,
  extraActions,
  backgroundMap,
}: {
  avatarSource: string | null;
  displayName: string | null;
  nickname: string | null;
  team: string | null;
  level: string | null;
  platform: string | null;
  /** Declared roles without the main one (when there is one). */
  roles: string[];
  primaryRole?: string | null;
  /** Proven ownership plus a complete profile (evaluateVerification), never a visual choice. */
  verified?: boolean;
  country?: string | null;
  /** Stable id used only to pick the decorative background when there is no map. */
  seed?: string | undefined;
  matches: ReadonlyArray<{ map: string | null }> | null;
  /** VGL 5.2 (12): e.g. the public profile shortcut, after the two existing links. */
  extraActions?: ReactNode;
  /**
   * VGLX: the card always has a map behind it — the best map (map-rank-v1) when there is one,
   * else the most played map (stable order), else a local art fixed per player.
   */
  backgroundMap?: string | null | undefined;
}) {
  const t = useT();
  const lead = matches ? leadingMap(matches) : null;
  const name = displayName || nickname;
  const scene =
    backgroundMap ??
    lead?.map ??
    (matches ? (mapPool(matches).entries[0]?.map ?? null) : null) ??
    heroFallbackMap(seed);
  return (
    <MapArt map={scene} className="vgl-rise rounded-xl border border-border">
      <div
        className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-5 p-4 sm:gap-x-6 sm:p-7 xl:grid-cols-[auto_minmax(0,1fr)_auto]"
        data-profile-hero
      >
        <span
          className="vgl-ring relative flex size-[76px] aspect-square shrink-0 self-start items-center sm:size-[104px] justify-center overflow-hidden rounded-full border-2 border-primary/60 p-1"
          data-profile-avatar-frame
        >
          <UserAvatar
            source={avatarSource}
            name={name}
            size={88}
            className="aspect-square size-full rounded-full"
          />
        </span>
        <div className="min-w-0">
          <p className="font-mono text-xs uppercase tracking-[0.12em] text-primary sm:tracking-[0.2em]">
            {t("vgl.profile.hero.eyebrow")}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2
              className="min-w-0 break-words font-display text-2xl font-bold leading-tight text-foreground sm:text-4xl"
              data-profile-nickname
            >
              {nickname || displayName || t("vgl.profile.hero.noName")}
            </h2>
            {country ? <CountryFlag code={country} size="md" /> : null}
            {verified ? (
              <span
                className="inline-flex items-center gap-1 rounded-md border border-success/40 bg-success/10 px-2 py-0.5 text-xs font-semibold text-success"
                data-profile-verified
              >
                <BadgeCheck className="size-3.5" aria-hidden />
                {t("pf2.hero.verified")}
              </span>
            ) : null}
          </div>
          {nickname && displayName && nickname !== displayName ? (
            <p
              className="mt-0.5 break-words text-sm text-muted-foreground"
              data-profile-display-name
            >
              {displayName}
            </p>
          ) : null}
        </div>
        {/* Tags: under the name from `sm`, full width on phones (no squeezed column). */}
        <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:-mt-2 xl:col-start-2 xl:row-start-2">
          <ul className="flex flex-wrap gap-2 text-xs" data-profile-hero-tags>
            {primaryRole ? (
              <li
                className="inline-flex items-center gap-1 rounded-full border border-context bg-context/20 px-2.5 py-1 font-semibold text-context"
                data-profile-primary-role
              >
                <Star className="size-3 fill-current" aria-hidden />
                <span className="sr-only">{t("pf2.summary.mainRole")}: </span>
                {primaryRole}
              </li>
            ) : null}
            {team ? (
              <li className="rounded-full border border-border-strong bg-background/60 px-2.5 py-1">
                {team}
              </li>
            ) : null}
            {level ? (
              <li className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-primary">
                {level}
              </li>
            ) : null}
            {platform ? (
              <li className="rounded-full border border-border-strong bg-background/60 px-2.5 py-1">
                {platform}
              </li>
            ) : null}
            {roles.map((r) => (
              <li
                key={r}
                className="rounded-full border border-context/40 bg-context/10 px-2.5 py-1 text-context"
              >
                {r}
              </li>
            ))}
          </ul>
        </div>
        <div className="col-span-2 flex min-w-0 flex-col gap-4 xl:col-span-1 xl:col-start-3 xl:row-span-2 xl:row-start-1 xl:items-end">
          <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
            {matches ? (
              <p className="text-sm text-muted-foreground" data-profile-hero-matches>
                <span className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {matches.length}
                </span>{" "}
                {t("vgl.profile.hero.matches")}
              </p>
            ) : null}
            {lead ? (
              <p className="flex items-center gap-2 text-sm" data-profile-hero-map={lead.map}>
                <MapEmblem map={lead.map} className="size-7" />
                <span>
                  <span className="block text-xs text-muted-foreground">
                    {t("vgl.profile.hero.topMap")}
                  </span>
                  <span className="font-medium text-foreground">
                    {mapDisplayName(lead.map)} ·{" "}
                    {fill(t("vgl.profile.hero.mapMatches"), { n: lead.matches })}
                  </span>
                </span>
              </p>
            ) : null}
          </div>
          <div
            className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-start [&>:nth-child(3)]:col-span-2 [&_a]:justify-center"
            data-profile-hero-actions
          >
            <Link
              to="/player-dna"
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 text-sm font-medium text-primary hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <GameIcon name="dna" className="size-4" />
              {t("vgl.profile.hero.dna")}
            </Link>
            <Link
              to="/matches"
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border-strong bg-background/60 px-3 text-sm font-medium text-foreground hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <GameIcon name="map" className="size-4" />
              {t("vgl.profile.hero.matchesLink")}
            </Link>
            {extraActions}
          </div>
        </div>
      </div>
    </MapArt>
  );
}
