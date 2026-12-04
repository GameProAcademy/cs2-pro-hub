# Activation rules (server)

Implemented in `decideActivation` (`src/lib/onboarding/activation.ts`), called only by
`getActivationState` on the server.

1. **Admin** (`is_admin_master`) → activated (`ADMIN`).
2. **Grandfathered**: `profiles.created_at < ONBOARDING_GATE_EFFECTIVE_AT`
   (`2026-12-04T04:00:00Z`) → activated (`GRANDFATHERED`). Every account that existed before the
   release keeps full access (checked before deploy: 4 profiles, newest 2026-11-17, 0 after the
   cutoff). Unknown creation date = treated as new (gated).
3. Otherwise activated when **valid matches ≥ `REQUIRED_VALID_MATCHES` (3)** (`MATCHES`), else
   `PENDING`.

## What is a valid match

A match counts when it appears in the player's own overview (`loadPlayerOverview`, the same list
as the Matches page) with `source === "demo"`, counted once per `matchId`. That list already
contains only canonical matches attached to the authenticated player through the existing
identity rules (Match Identity Resolver / Player Identity Graph) and excludes quarantined ones.

Does **not** count: files or upload attempts; jobs queued/processing; identity pending or
unresolved; invalid/rejected/failed/quarantined; duplicates of the same match (SHA-256 dedup and
the `matchId` set); FACEIT-listed matches without a processed demo (`source !== "demo"`).

## Known trade-offs

* The decision is derived, not stored: if the player later deletes matches below 3, the account
  is gated again until it has 3. (Grandfathered and admin accounts are unaffected.)
* `required_valid_matches` is one constant; changing it applies at the next query.
