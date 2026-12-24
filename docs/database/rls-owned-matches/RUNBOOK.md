# Application runbook: RLS ownership once per statement

Status: **followed in production on 2026-12-24, 16:27 to 16:58 (Brasília), with the owner's approval.** Results:
`APPLIED.md`. The cycle had been rehearsed twice on a disposable Supabase with the real application (section 6).
Section 1 is kept as it was followed; section 2 is still valid. Any new production step needs a new explicit approval.

## 1. Checklist (done; do not apply again)

Run as `postgres`, in the SQL editor or an equivalent session. Not through the migration tool: the file
controls its own transaction.

**Before**

- [ ] The owner approved this commit, by its hash.
- [ ] `lab/make_guarded.py --check` and `scripts/ci/ownership_gate.py` pass on that commit.
- [ ] **Somebody is signed in to the test account.** Production had 0 live sessions on the morning of 2026-12-24; without one
      the file refuses to apply (`NO SESSION TO CHECK WITH`). A signed-in administrator and an account
      with a second factor cover two more lines of the report.
- [ ] Quiet moment: no demo in processing, no database backup running, few people in the app.
- [ ] `03_verify.sql` with `current` in its first statement: no `FAIL`. Save the report. It reads through
      the slow policies: 8 s in the lab at production size, 12.8 s in production. No report means not checked.
- [ ] Save the `pg_stat_statements` lines of the three functions.
- [ ] `02_rollback.sql` open in a second tab.

**Apply**

- [ ] Run `04_apply_guarded.sql` once, whole. It takes the locks, creates the helper, changes four policies, runs the
      checks and only then commits.
- [ ] If it ends with an error, nothing was changed. Run `ROLLBACK;` in the same tab to clear the session,
      read the message and see section 2.

**After, at once**

- [ ] `03_verify.sql` as it is: no `FAIL`. Any `FAIL` or error: roll back (section 2).
- [ ] In the app: sign in, `/matches`, one match page, `/arsenal` and one Coach question on the test account.
- [ ] After 15 minutes: no new `ARSENAL_*_FAILED` or permission errors in Workers Logs.
- [ ] Compare `pg_stat_statements`. Expected: a clear drop in the mean of the three functions.
- [ ] Record the change as a migration in the repository, in a separate PR approved by the owner, and list that
      file in `scripts/ci/ownership/contract.json`. Until then the repository does not describe production.
      **Open:** #749 is a draft; the file is already listed in the contract.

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
2. `tables busy for 15 s` means that nothing changed: run it again. If it repeats, a long query is in the way
   (`pg_stat_activity`); the owner decides whether to end it.
3. Run `03_verify.sql` with `current`: no `FAIL`.
4. Record the time and the report.

It touches no data, so there is nothing to restore. In the rehearsal it took 30 to 40 ms, and `pg_dump` of the
whole database schema (39,671 lines) was identical to the original after each rollback.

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

Conclusion: created by `postgres`, it gives exactly the access that `owns_canonical_match` gives. Checked in production
after the application: 119 identities x 29 matches, 0 different.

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

## 5. Locks and what users notice

| Limit                       | Value  | What it covers                                                                       |
| --------------------------- | ------ | ------------------------------------------------------------------------------------ |
| Trying to get every lock    | 15 s   | Nothing stays locked between attempts. Then: `tables busy for 15 s`, nothing changed |
| `lock_timeout` while trying | 100 ms | Per lock, far below `deadlock_timeout` (1 s)                                         |
| `statement_timeout`, checks | 6 s    | The block that verifies before `COMMIT`                                              |
| `transaction_timeout`       | 7 s    | Everything from the moment the tables are locked. The API gives up at 8 s            |

**More than four tables stop.** On Supabase, any `ALTER POLICY` run by `postgres` also locks 23 tables of `auth`,
`storage` and `realtime`, `auth.sessions` and `auth.users` included (`supautils.policy_grants`; production has
the same setting). So for as long as the change holds its locks, **sign-in and every API request wait**, not
only the readers of the four tables. They are not refused: they continue when it ends.

In the rehearsal, with 8 clients using the API and Auth: apply 0.4 to 0.7 s, roll back 30 to 50 ms, longest request
under 1 s, 0 errors in 40 changes in a row. In production the locks were held for about 4.9 s and no request arrived meanwhile;
the ceiling is 7 s.

### Two defects of the previous version, found by this rehearsal

The version reviewed on 2026-12-22 was superseded before the application. Under traffic it could:

1. **Deadlock**: 11 of 40 changes, and 95 requests of users ended in error. First it waited for one table while
   holding another; then, with that fixed, for the hidden Auth tables.
2. **Hold tables for longer than its limits suggested**: `lock_timeout` counts per lock, so four waits plus the checks
   could reach about 18 s, more than the API waits.

## 6. Results of the rehearsal

Disposable Supabase on GitHub Actions, the 297 migrations, real Auth, API, server functions and browser, synthetic
users. Run [51630253310](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/51630253310); reports in `rehearsal/`.

| Step                               | 1st cycle          | 2nd cycle          |
| ---------------------------------- | ------------------ | ------------------ |
| `03_verify.sql`, `current`, before | 33 PASS, 0 FAIL    | 33 PASS, 0 FAIL    |
| Application, 15 kinds of access    | pass               | pass               |
| `04_apply_guarded.sql`             | committed          | committed          |
| `03_verify.sql`, `proposal`        | 39 PASS, 0 FAIL    | 39 PASS, 0 FAIL    |
| Application with the new policies  | pass, same answers | pass, same answers |
| `02_rollback.sql`                  | committed          | committed          |
| `03_verify.sql`, `current`, after  | 33 PASS, 0 FAIL    | 33 PASS, 0 FAIL    |
| Whole catalog against the original | identical          | identical          |

- One line of each report is `NOT COVERED`: the app signs out the account inactive by inactivity, so it had no session
  left. The API test and `VERIFY.md` cover that state.
- **22 provoked failures** (each table and `auth.sessions` busy, both timeouts, cancel, terminated session,
  client killed, database server killed), on the apply and on the rollback: the catalog was identical afterwards
  every time (`rehearsal/FAILURES.md`).

## 7. Residual risks

1. **Pause in production.** Measured: about 4.9 s, more than the rehearsal showed. A rollback also takes the locks, without the
   check inside, so it should be shorter; that was not measured in production.
2. **A long query blocks the change**, a backup for example. It then refuses after 15 s; users notice nothing.
3. **Version.** The rehearsal ran on PostgreSQL 17.6 (what the Supabase CLI ships) and the SQL lab on 17.12, the production version.
4. **Real gain.** Measured once per item on an account with 3 matches (`APPLIED.md`); not measured on a larger account.
5. **Future ambiguous ticks.** The `LIMIT 1` check runs at application time, not for each new demo.
6. **Existing defect, not caused nor fixed here.** The API keeps the first 1,000 rows of an answer. One production
   player (13 matches) gets 1,204 rows from `arsenal_usage_rows`: 199 of 438 damage rows and the 5 of team damage fall
   outside, so that Arsenal is incomplete today. Both policies keep the same rows in the lab (`ROWCAP.md`).

What is proven where: `EVIDENCE.md`.
