# Application runbook: RLS ownership once per statement

Status (2026-12-22): **nothing here was run in production.** Every production step needs the owner's
explicit approval. Lab evidence is in the generated files of this folder.

## 1. Checklist

Run as `postgres`, in the SQL editor or an equivalent session. Not through the migration tool: the file
controls its own transaction.

**Before**

- [ ] The owner approved this commit, by its hash.
- [ ] `lab/make_guarded.py --check` passes, so file 04 matches files 01 and 03.
- [ ] No demo in processing and low traffic. The four tables are locked during the application.
- [ ] A staff member is signed in, and a second-factor account if possible. Otherwise those lines read
      `NOT COVERED`.
- [ ] `03_verify.sql` with `current` in its first statement: no `FAIL`. Save the report. It reads through
      the slow policies: 8 s in the lab at production size, perhaps 40 s in production. No report means not checked.
- [ ] Save the `pg_stat_statements` lines of the three functions.
- [ ] `02_rollback.sql` open in a second tab.

**Apply**

- [ ] Run `04_apply_guarded.sql` once. It creates the helper, changes four policies, runs the checks and
      only then commits. Any `FAIL` raises `proposal undone, checks failed: ...` and nothing remains.
      The same happens if a lock takes over 3 s or a statement over 6 s.

**After, at once**

- [ ] `03_verify.sql` as it is: no `FAIL`. Any `FAIL` or error: roll back (section 2).
- [ ] In the app: `/arsenal`, one match page and one Coach question on the test account; one match list as staff.
- [ ] After 15 minutes: no new `ARSENAL_*_FAILED` or permission errors in Workers Logs.
- [ ] Compare `pg_stat_statements`. Expected: a clear drop in the mean of the three functions.
- [ ] Record the change as a migration in the repository, in a separate PR approved by the owner. Until then
      the repository does not describe the production policies.

`03_verify.sql` reads real accounts. For each user it sets JWT claims locally, inside a read-only
transaction, and compares what RLS shows with the rule. It returns counts, never ids.

## 2. Rollback

| When                                                              | Action                                                    |
| ----------------------------------------------------------------- | --------------------------------------------------------- |
| File 04 stops with an error                                       | Nothing to undo. Run `03_verify.sql` with `current`       |
| `03_verify.sql` shows `FAIL` or stops after the commit            | Run `02_rollback.sql` immediately                         |
| A user sees too much or too little; permission errors in the logs | Run `02_rollback.sql` immediately, investigate afterwards |
| The means do not improve, but nothing fails                       | No urgency; decide with the owner                         |

1. Run `02_rollback.sql` as `postgres`. It restores the four expressions and drops the helper in one transaction.
2. `lock timeout` means that nothing changed: run it again.
3. Run `03_verify.sql` with `current`: no `FAIL`.
4. Record the time and the report.

It touches no data, so there is nothing to restore. In the lab, the catalog after the rollback is identical
to the original (65 rows compared), and the change can be applied again.

## 3. Security review of `private.caller_canonical_match_ids()`

| Point              | Finding                                                                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Effective owner    | `postgres`: not superuser, `bypassrls`, owner of the four tables read. Same owner as `owns_canonical_match`. Now explicit in the SQL            |
| Other creators     | `service_role` and `gp_migrator` cannot apply the file, even with `CREATE` on `private`. A helper owned by `gp_migrator` returns nothing        |
| `SECURITY DEFINER` | Needed: the caller has no direct read of every table involved. Same model as the current function                                               |
| `search_path`      | Empty, and every name is qualified. Fake temporary tables, a fake `auth.uid()` and a hostile path changed nothing                               |
| Tables read        | `player_profiles`, `matches`, `match_participants`, `demo_jobs`. Read only, and it returns ids only                                             |
| `auth.uid()`       | The only source of identity; there is no argument. Without claims the result is empty                                                           |
| `EXECUTE`          | `postgres` and `authenticated` only. `PUBLIC`, `anon` and `service_role` revoked; production has no default grant for schema `private`          |
| Schema `private`   | No `USAGE` for API roles, so a direct call is denied. It also holds internal tables of the pipeline: **never grant `USAGE` on it to API roles** |
| MFA, sessions      | The helper does not check them, as `owns_canonical_match` does not. The restrictive policy does, and it is unchanged                            |

Conclusion: created by `postgres`, it gives exactly the access that `owns_canonical_match` gives today.

## 4. Decision on `LIMIT 1`

`arsenal_usage_rows` looks up the weapon fired on the tick of a hit with `LIMIT 1` and no `ORDER BY`.

**Decision: the function does not change in this delivery, and the application is blocked if the ambiguity exists.**

- With one weapon per tick, the order cannot change the answer. Production has 0 ticks with two weapons
  (2026-12-22). Files 03 and 04 check it again; one case is enough to undo the application.
- With 480 ambiguous ticks created in the lab, the answer was the same under both policies in four access paths.
  Totals of hits and damage matched the events, and every weapon returned had been fired by that player on that tick.
- The choice between two weapons stays arbitrary, as today. PostgreSQL does not guarantee it. The app limits
  the effect: `resolveHitWeapon` ignores a shot weapon that is not compatible with the hit.
- An `ORDER BY` would choose a weapon by rule, which is a change of meaning. If two-weapon ticks ever appear,
  the suggestion is to prefer the weapon compatible with the hit, as a separate change with its own approval.

## 5. Residual risks

1. **Time with the tables locked.** About 1 s in the lab at production size. Production looks about five times slower,
   so about 5 s is possible, close to the 6 s limit. Past it the application undoes itself. Reads of the four
   tables wait meanwhile.
2. **Coverage in production.** On 2026-12-22 there are 3 live sessions of 2 users, none staff and none waiting for a second
   factor. Those states are proven in the lab and by unchanged functions, not by a real production session.
3. **Two copies of the ownership rule.** A change to `owns_canonical_match` must also change the helper. No CI gate enforces it.
4. **Real gain unknown.** The lab shows the ratio, not production times. Its load test shared 2 cores between server and clients.
5. **App not run against the new policies.** The three functions and direct reads were tested, not the screens.
6. **Future ambiguous ticks.** The check runs at application time, not for each new demo.
