# Rights of the API roles on tables

Status (2026-12-24): migration written and tested on a disposable Supabase. **Not applied in production.** Applying it
needs the owner's explicit approval, separate from the merge.

- Migration: `supabase/migrations/20261224200000_api_roles_least_privilege.sql`. Rollback: `rollback.sql`.
- Gate: `scripts/ci/privilege_gate.py`, contract in `scripts/ci/privileges/contract.json`, workflow `privilege-gate.yml`.

## Problem and cause

`anon` and `authenticated` are the roles of a visitor and of a signed-in user. RLS filters what they read and write by
row. It does not filter `TRUNCATE`, `REFERENCES`, `TRIGGER` or `MAINTAIN`, which the application never uses.

Default privileges of schema `public` gave every right on each new table to both roles. Migrations then removed only the
rights they named, so five tables kept the rest: `gamepro_entitlements` (both roles), `death_feedback`,
`match_trajectories`, `round_trajectories` and `player_goal_notes` (`authenticated`).

## What changes

| Object                                           | Before                                                        | After                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------- | --------------------------------------------------------------------- |
| The five tables                                  | `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN` for API roles | None of the four. `SELECT`, `INSERT`, `UPDATE`, `DELETE` as they were |
| Tables created later by `postgres` in `public`   | Everything for both roles                                     | Nothing: the migration must `GRANT` what the table needs              |
| `service_role`, owner, policies, functions, rows |                                                               | No change                                                             |

140 of the 148 tables created by the migrations already have explicit grants. The other 8 rely only on the default of
`service_role`, which stays, or existed before this change.

**When you create a table:** enable RLS and write `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated` with only
what is needed. Without it the API answers "permission denied", which is the safe failure.

## Granted, exploitable, unknown

- **Granted:** the rights above.
- **Proven path to use them:** none found. The REST API has no `TRUNCATE`; it exposes only `public` and
  `graphql_public`; `anon` and `authenticated` cannot log in to the database; no function they can execute in an exposed
  schema runs SQL built at run time, contains `TRUNCATE` or calls schema `net`. The gate now checks these points.
- **Not proven:** the internal code of the platform services (Storage, Realtime, Auth), which run queries as these roles.
  A future function with dynamic SQL would have opened the path. That is why the rights go away instead of relying on
  the API.

## Schema `net` (pg_net): not changed

- The tables and functions belong to `supabase_admin` and are open to `PUBLIC`. `postgres`, which runs the migrations, is
  neither the owner nor a member of that role, and has no grant option: its `REVOKE` changes nothing (tested).
- The scheduled jobs run as `postgres` and reach `net.http_post` through that same right of `PUBLIC`. Removing it without
  granting `postgres` first would stop them (tested).
- The schema is not exposed by the API. The gate fails if it becomes exposed, or if a function open to users calls it.
- Closing it needs Supabase support, or a change of the extension by the platform. Request: grant `postgres` and
  `service_role` explicitly, then revoke `PUBLIC`, `anon` and `authenticated`.

## Applying it (future approval)

1. Approve the commit. No long transaction, outside the backup window (03:00 to 04:00 in Brasília).
2. Save the output of `python3 scripts/ci/privilege_gate.py --print-sql`, a read-only query.
3. Run the migration file whole, as `postgres`. It checks itself and undoes everything if another right changes.
4. Run the query of step 2 again. Expected: no row about the five tables or about default rights.
5. As a user: read the profile goals notes, the match replay and the paid access; give and remove an opinion on a death.
6. Record the version in the migration history, with the approval of the owner.

**Roll back** with `rollback.sql` if the API answers "permission denied" for something that worked. It reopens the rights.

Never test with a real `TRUNCATE` in production, not even inside a transaction: it locks the table for everyone.

## Known limits

- `raw_evidence_artifacts` and `raw_evidence_chunks` get every right in a database built from the repository
  (`20260926070000`), not in production. It is an earlier difference with its own task, listed as an exception in the
  contract. The gate asks to remove the exception once it is not needed.
- 16 other tables keep `MAINTAIN` for `authenticated`. It cannot read or change rows. The gate stops the list from growing.
- Tables created in `public` by `supabase_admin` still get the platform's defaults, which `postgres` cannot change. The
  gate checks tables, whoever created them.
- Defaults of functions and sequences did not change.
