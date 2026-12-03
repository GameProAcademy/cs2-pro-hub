/**
 * FACEIT MATCH INTELLIGENCE — what FACEIT said, kept with the FACEIT observation.
 *
 * When a demo later joins the same canonical match, the demo projection writes the player's
 * `match_metrics` row (demo precedence). The FACEIT values must survive that for provenance and
 * audit, so the FACEIT sync stores them on its OWN `match_sources` row (`metadata`):
 *
 *   player_metrics: { [playerId]: { kills, deaths, … } }   // FACEIT's numbers, nulls kept
 *   roster_game_ids: string[]                                // FACEIT-reported game accounts
 *
 * `roster_game_ids` are the SteamID64s FACEIT reports for the match roster (`game_player_id`).
 * They are used ONLY as evidence for an EXPLICIT, player-initiated demo association
 * (`association.ts`); the automatic Match Identity Resolver keeps using graph-proven identities.
 */
import { normalizeSteamId64 } from "@/lib/identity/identity.normalize";

import type { FaceitMatch } from "@/lib/faceit/faceit.types";

export function faceitRosterGameIds(details: FaceitMatch | null): string[] {
  const out = new Set<string>();
  for (const team of Object.values(details?.teams ?? {})) {
    for (const member of (team?.roster ?? []) as Array<Record<string, unknown>>) {
      const id = normalizeSteamId64(member["game_player_id"]);
      if (id) out.add(id);
    }
  }
  return [...out].sort();
}

export function mergeFaceitSnapshot(
  metadata: unknown,
  playerId: string,
  metrics: Record<string, number | null> | null,
  rosterGameIds: readonly string[],
): Record<string, unknown> {
  const base =
    metadata && typeof metadata === "object" && !Array.isArray(metadata)
      ? { ...(metadata as Record<string, unknown>) }
      : {};
  const prev =
    base["player_metrics"] && typeof base["player_metrics"] === "object"
      ? { ...(base["player_metrics"] as Record<string, unknown>) }
      : {};
  if (metrics) prev[playerId] = metrics;
  base["player_metrics"] = prev;
  if (rosterGameIds.length) base["roster_game_ids"] = [...rosterGameIds];
  return base;
}
