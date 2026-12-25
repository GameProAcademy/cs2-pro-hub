# Reconciliation: the migrations and the match ownership policies of production

Status: merged, and **recorded in the migration history of production on 2026-12-24 at 21:34 (Brasília)** with the owner's
approval. Only the version `20261224193000` was recorded; the file was not run, because the change was already there.
`verify.sql` before recording: `RECONCILED`. The history went from 289 to 290 versions and the older ones are the same.

- Migration: `supabase/migrations/20261224193000_rls_owned_matches_reconciliation.sql`.
- Verifier, read-only: `verify.sql`. Tests: `scripts/ci/rls-reconciliation/`, workflow `rls-reconciliation.yml`.

## The difference, before the merge

|                                                   | Production                                                  | A database built from the migrations of `main`         |
| ------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------ |
| Read policies of the four tables                  | `match_id IN (SELECT private.caller_canonical_match_ids())` | `owns_canonical_match(match_id)`, called for every row |
| `private.caller_canonical_match_ids()`            | Exists                                                      | Does not exist                                         |
| Recorded in `supabase_migrations`                 | No                                                          | No                                                     |
| `owns_canonical_match`, `account_access_required` | The same                                                    | The same                                               |

The four tables are `round_events`, `match_rounds`, `round_players` and `match_participants`.

The change ran in production on 2026-12-24, from 19:33:15 to 19:33:20 UTC, by hand and with the owner's approval: file
`docs/database/rls-owned-matches/04_apply_guarded.sql` of commit `4cfc742d` (pull request #747, which has the evidence).
It left no trace in the migration history. Until this file is merged, a new database, a restore from the migrations and
every test in CI have the old, slow policies, and a later migration would be written against a state that is not the real one.

## What the migration does

| It finds                                   | It does                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| The state of production                    | Only reads the catalog. No command, no catalog row written, nobody waits |
| The state before the change, complete      | The same function, rights and four `ALTER POLICY` that ran in production |
| Anything else, half of the change included | Stops with `RLS_RECONCILIATION`, says what is different, changes nothing |

Being idempotent is right here because both starting points are known exactly. It compares the full text of the policies,
the definition, owner and rights of the function, the policies that block accounts, RLS on the tables and access to
schema `private`. A plain `CREATE OR REPLACE` with `ALTER POLICY` would also be repeatable, but it would overwrite a later
legitimate change and lock the tables of production for nothing.

No policy is created or removed. Who sees which match does not change.

## Proof

- `verify.sql` reduces the eight policies and both functions, with owner and rights, to one fingerprint. Production,
  read-only on 2026-12-24: `e41647654552bb56d2d2b62d7d710b02`. The test requires the same value from a database built
  from every migration.
- From the state before the change, the catalog differs afterwards in four policies and one function, nothing else.
- 16 synthetic users and 60 matches, read through the real policies: the same rows in the four tables before and after,
  no foreign match, no own match missing, staff as before, a blocked account sees nothing.
- 11 altered states are refused, each with nothing changed; a failure in the last command undoes everything.
- With its function broken on purpose, the tests fail in five steps.

The tests cannot reproduce the size and traffic of production. That was measured there, and it is in the documents of #747.

## Merging and recording it (done on 2026-12-24)

1. **Merging changes nothing in the production database.** Nothing in this repository applies migrations there.
2. It does not depend on the order in which #747, #748 and this pull request are merged. #747 already lists this file
   in the contract of its ownership gate.
3. **Never use `supabase db push` in production for this.** Compared on 2026-12-24, 269 versions are in both histories, 20 only
   in production and 28 only in the repository. 15 of those are the same migration under another timestamp; the other 13
   files have no version recorded in production. `db push` would try to run all 28 again, or refuse the whole history.
4. To record it, with a separate approval: run `verify.sql`; if the state is `RECONCILED`, record only the version
   `20261224193000` in the history. Running the file itself is optional: it does nothing in that state.
5. If the state is not `RECONCILED`, stop and compare item by item.

The rest of the difference between the two histories is older and outside this change.

**Undo.** In production the return is `docs/database/rls-owned-matches/02_rollback.sql` (#747). If it is ever used after this
migration was recorded, write a new migration that says so; do not edit this file.
