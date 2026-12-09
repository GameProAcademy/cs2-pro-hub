/**
 * Team banner source — shared by the dashboard hero (/team) and the public team profile (/t/$slug).
 *
 *  1. The owner's own banner (a short-lived signed URL built server-side) always wins.
 *  2. Without one, a CS2 map artwork that already ships with the project (/public/cs2/maps/art,
 *     see src/lib/cs2/assets.ts) is picked from the team's slug. Same team → same map on every
 *     render, reload and page, so the dashboard and the public profile always match.
 *  3. If no map asset exists, the caller keeps its plain VGL gradient.
 *
 * Nothing is uploaded or stored: the map is chosen on the fly and the owner's file is never touched.
 */
import { mapAssets } from "@/lib/cs2/assets";

/** Active-duty style pool, in a fixed order (the order is part of the stable choice). */
export const TEAM_FALLBACK_MAPS = [
  "de_dust2",
  "de_mirage",
  "de_inferno",
  "de_nuke",
  "de_ancient",
  "de_anubis",
  "de_overpass",
  "de_vertigo",
] as const;

/** FNV-1a 32-bit: tiny, stable across runtimes, good enough to spread slugs over 8 maps. */
export function stableHash(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The map for a team without a banner; only maps whose artwork exists are eligible. */
export function teamFallbackMap(
  seed: string,
  available: (map: string) => boolean = (m) => mapAssets(m) !== null,
): string | null {
  const pool = TEAM_FALLBACK_MAPS.filter(available);
  if (!pool.length || !seed) return null;
  return pool[stableHash(seed) % pool.length] ?? null;
}

export type TeamBannerSource =
  { kind: "custom"; url: string } | { kind: "map"; map: string; url: string } | { kind: "none" };

export function teamBannerSource(
  bannerUrl: string | null | undefined,
  seed: string,
  opts: { customFailed?: boolean } = {},
): TeamBannerSource {
  if (bannerUrl && !opts.customFailed) return { kind: "custom", url: bannerUrl };
  const map = teamFallbackMap(seed);
  const art = map ? mapAssets(map)?.art : null;
  return map && art ? { kind: "map", map, url: art } : { kind: "none" };
}
