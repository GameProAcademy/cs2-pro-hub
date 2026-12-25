# Rights of the API roles on tables

Status: **applied in production on 2026-12-24 at 21:32 (Brasília, 00:32 UTC on 12-25)**, once, with the owner's approval, from
`main` `e3e106a1`. The rollback was not needed. The version `20261224200000` was recorded in the migration
history of production the same day at about 22:32, with the owner's approval and without running the file again.

| Check in production, before and after              | Result                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| File                                               | sha256 `1def3057742be6cf735f07c7c5436df30880ac49b07aeb392b9c3fb4399d81c8`            |
| Text that ran                                      | The block recorded by the database has the md5 of the one in the file; 1 call, 91 ms |
| Rights removed                                     | 40: 24 on the five tables, 16 defaults. Every other right the same, by md5           |
| Policies, functions, owners, RLS, column rights    | The same                                                                             |
| `service_role`, objects of `supabase_admin`, `net` | The same                                                                             |
| `gamepro_entitlements`                             | 32 rows, the same content                                                            |
| As a user                                          | Same answers of the API; note and opinion on a death created, edited and removed     |
| History                                            | From 290 to 291 versions; the other 290 the same, by md5                             |

- Migration: `supabase/migrations/20261224200000_api_roles_least_privilege.sql`. It undoes itself if an owner, an RLS
  flag, a policy or any other right in the database changes with it.
- Rollback: `rollback.sql`, with preconditions (below). Its tests: `scripts/ci/privileges/rollback_refusals.sh`.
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

**When you create a table or a view:** enable RLS (tables) and write `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated` with only
what is needed. Without it the API answers "permission denied", which is the safe failure. This includes tables made in the
Supabase dashboard, and views that a migration drops and creates again.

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
- The scheduled jobs run as `postgres`. In production `net.http_post` runs with the rights of its caller, so they need that
  same right of `PUBLIC`. Removing it without granting `postgres` first would stop them (tested in that mode).
- The schema is not exposed by the API. The gate fails if it becomes exposed, or if a function open to users calls it.
- **Supabase documents that it does not change these grants for a single project**
  ([page](https://supabase.com/docs/guides/troubleshooting/revoking-access-to-pg_net-objects-has-no-effect-0bbc16)) and that
  removing the ones of `PUBLIC` breaks `pg_net`. A request to support is prepared, but expect a refusal.
- The rights that would replace `PUBLIC` are tested here with the real worker. To queue a call: `USAGE` on the schema, `INSERT`
  and `SELECT (id)` on the queue, `USAGE` on its sequence, `EXECUTE` on `http_post`, `wake` and the two encoding functions.
  To send it: the worker runs as `postgres` in production, so `postgres` also needs `SELECT` and `DELETE` on the queue and
  `SELECT`, `INSERT` and `DELETE` on `_http_response`. With only the first group, calls are accepted and never sent.
- What the project controls, and Supabase recommends: do not expose `net` in the API, give `LOGIN` to few roles, and treat every
  header sent through `pg_net` as readable by any role that can connect. Dropping and creating the extension again does not help.

## Applying it (done on 2026-12-24, steps 1 to 5)

1. Approve the commit. No long transaction, outside the backup window (03:00 to 04:00 in Brasília).
2. Save the output of `python3 scripts/ci/privilege_gate.py --print-sql`, a read-only query.
3. Run the migration file whole, as `postgres`. It checks itself and undoes everything if another right changes.
4. Run the query of step 2 again. Expected: no row about the five tables or about default rights.
5. As a user: read the profile goals notes, the match replay and the paid access; give and remove an opinion on a death.
6. Record the version in the migration history, with the approval of the owner.

## Rolling back

Only if the API answers "permission denied" for something that worked: `rollback.sql` reopens what was closed.

It runs only from the exact state that the migration leaves. Before the first `GRANT` it checks:

1. the five tables exist, belong to `postgres`, have the known columns and have RLS on, not forced;
2. every role has on them exactly the rights that the migration leaves, with no right on single columns;
3. the default rights of `postgres` on new tables of `public` are exactly the ones that the migration leaves.

Any difference means a later change. It stops with `ROLLBACK_REFUSED`, lists every difference and changes nothing: write
a change for that specific case instead of forcing the file. After the grants it checks that the result is the state from
before the migration and that nothing else moved (`ROLLBACK_UNDONE` otherwise). Everything is one block in one
transaction, so a client that ignores errors cannot leave half of it. 26 cases are tested, among them 24 that must be
refused or undone; without the preconditions 25 of the 26 fail.

It does not look at policies: a policy added later stays as it is.

Never test with a real `TRUNCATE` in production, not even inside a transaction: it locks the table for everyone.

## Known limits

- 16 other tables keep `MAINTAIN` for `authenticated`: see the next section. The gate stops the list from growing.
- Tables created in `public` by `supabase_admin` still get the platform's defaults, which `postgres` cannot change. The
  gate checks tables, whoever created them.
- Defaults of functions and sequences did not change.

## `MAINTAIN` on 16 other tables: studied, not changed

- **Origin.** The same default rights. The migrations of these tables removed the other rights one by one, by name, and none of
  those lists has `MAINTAIN`, which exists only since PostgreSQL 17.
- **What it allows.** `VACUUM`, `ANALYZE`, `CLUSTER`, `REINDEX`, `REFRESH MATERIALIZED VIEW` and `LOCK TABLE`. It does not
  read, change or delete a row, and does not go around RLS. The worst case is availability: a lock that stops the others.
- **Can it be used today?** No path found. The API has no such command, the role cannot log in to the database, and no
  function of `public` or `private` and no scheduled job contains one (production, read-only, 2026-12-24).
- **Does something need it?** Nothing found. In a trial on the disposable Supabase, without the 16 rights, every compared
  answer of the API was the same, including the reading of the 16 tables.
- **What removing it would give.** On 11 tables the role could no longer lock. On 5 (`catalog_content_groups`,
  `catalog_courses`, `catalog_lessons`, `player_profile_goals`, `player_profile_roles`) it still could, because `UPDATE` and
  `DELETE` also permit it.
- **Conclusion.** Tidiness with little gain, not an open hole. It belongs in a later change of its own, if the owner wants it.
